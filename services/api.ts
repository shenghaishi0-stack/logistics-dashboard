import axios, { AxiosInstance, AxiosRequestConfig, AxiosResponse } from 'axios';
import { useLogisticsStore } from './store';
import { getCarrierCode } from '../types';

// 定义API响应接口
export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  message?: string;
  error?: string;
}

// 定义物流API响应接口
export interface LogisticsApiResponse<T = any> {
  code: number;
  msg: T;
}

// 定义物流API参数接口
export interface CreateBatchTaskParams {
  appid: number;
  outerid: string;
  zffs: string;
  kdgs: string;
  kddhs: string;
  isBackTaskName?: string;
}

export interface GetBatchResultParams {
  appid: number;
  outerid: string;
  pageno: number;
  taskname: string;
}

export interface GetSingleResultParams {
  kdgs: string;
  kddhs: string;
  phone?: string;
  customer_name?: string;
  department_key?: string;
}

// 定义物流数据接口
export interface LogisticsData {
  kddh: string;
  kdgs: string;
  wuliuzhuangtai: string;
  tiaoshu: number;
  fachushijian: string;
  zuixinshijian: string;
  zuihouwuliu: string;
  xiangxiwuliu: string;
  chaxunshijian: string;
  dingdanhao: string;
  wwlyuan: string;
}

export interface BatchResultData {
  jindu: number;
  totalpage: number;
  list: LogisticsData[];
}

// 定义缓存接口
interface CacheItem<T = any> {
  data: T;
  timestamp: number;
}

// API调用工具类
class ApiService {
  private axiosInstance: AxiosInstance;
  private logisticsConfig: { appid: number; outerid: string };
  private cache: Map<string, CacheItem>;
  private cacheTTL: number; // 缓存过期时间（毫秒）


  constructor() {
    this.axiosInstance = axios.create({
      baseURL: '/api',
      timeout: 2400000, // 40分钟超时时间（2400秒）
      headers: {
        'Content-Type': 'application/json',
      },
    });
    
    // 物流API配置
    this.logisticsConfig = {
      appid: 346462, // 用户提供的appid
      outerid: '5DAD3AA8098741C0' // 用户提供的outerid
    };
    
    // 初始化缓存
    this.cache = new Map();
    this.cacheTTL = 10 * 60 * 1000; // 默认缓存10分钟

    // 请求拦截器：添加认证token、CSRF令牌和缓存检查
    this.axiosInstance.interceptors.request.use(
      async (config: any) => {
        // 确保config和config.headers存在
        if (!config) return config;
        if (!config.headers) {
          config.headers = {};
        }
        
        // 登录、注册和获取CSRF令牌的请求不需要添加Bearer token
        const isAuthRequest = config.url?.startsWith('/auth/login') || 
                            config.url?.startsWith('/auth/register') ||
                            config.url?.startsWith('/auth/csrf-token') ||
                            config.url === '/'; // 获取首页数据的请求也不需要token
        
        // 公开接口（无需认证）
        const isPublicRequest = config.url?.startsWith('/operation-logs/logout');
        
        if (!isAuthRequest && !isPublicRequest) {
          try {
            const authState = useLogisticsStore.getState().auth;
            console.log('检查认证状态:', {
              isAuthenticated: authState?.isAuthenticated,
              hasToken: !!authState?.token,
              hasUser: !!authState?.user
            });
            
            const token = authState?.token;
            
            if (token) {
              config.headers.Authorization = `Bearer ${token}`;
              console.log('添加Authorization头:', token.substring(0, 20) + '...');
            } else {
              console.warn('没有找到token，无法添加Authorization头');
            }
          } catch (error) {
            console.warn('获取token失败:', error);
          }
        }

        // 添加CSRF令牌（所有非GET请求都需要，但公开接口除外）
        try {
          const csrfToken = useLogisticsStore.getState().auth?.csrfToken;
          if (!isPublicRequest && csrfToken && config.method?.toLowerCase() !== 'get') {
            config.headers['X-CSRF-Token'] = csrfToken;
            console.log(`✅ 添加CSRF令牌到请求: ${csrfToken}`);
          } else if (!isPublicRequest && config.method?.toLowerCase() !== 'get') {
            console.warn('⚠️  没有找到CSRF令牌，无法添加到非GET请求');
            // 对于登录和注册请求，如果没有CSRF令牌，先获取
            // 但不在拦截器中发起新的请求，避免消息端口关闭错误
            // if (config.url?.startsWith('/auth/login') || config.url?.startsWith('/auth/register')) {
            //   console.log('🔄 登录/注册请求缺少CSRF令牌，先获取...');
            //   return await this.getCsrfTokenAndRetry(config);
            // }
          }
        } catch (error) {
          console.warn('获取CSRF令牌失败:', error);
        }

        return config;
      },
      (error) => {
        return Promise.reject(error);
      }
    );



    // 响应拦截器：统一处理响应和缓存数据
    this.axiosInstance.interceptors.response.use(
      (response: AxiosResponse<ApiResponse>) => {
        // 从响应头中提取CSRF令牌并存储起来
        const csrfToken = response.headers['x-csrf-token'];
        if (csrfToken) {
          useLogisticsStore.getState().setCsrfToken(csrfToken as string);
        }

        // ✅ 修复：正确处理后端返回的数据结构
        let processedResponse;
        
        // 检查是否是物流代理API的响应格式 { code: number, msg: any }
        if (response.data && typeof response.data === 'object' && 'code' in response.data && 'msg' in response.data) {
          const isSuccess = response.data.code === 1;
          processedResponse = {
            ...response,
            data: {
              success: isSuccess,
              data: response.data.msg,
              message: isSuccess ? '请求成功' : (
                typeof response.data.msg === 'object' && response.data.msg 
                  ? ((response.data.msg as any).logisticsQueryError || (response.data.msg as any).message || '请求失败')
                  : (response.data.msg || '请求失败')
              )
            }
          };
        } else {
          // 常规API响应格式 { success: boolean, data: any, message: string }
          processedResponse = {
            ...response,
            data: {
              success: response.data?.success !== false,
              data: response.data?.data || response.data,
              message: response.data?.message || '请求成功'
            }
          };
        }
        
        // 记录API请求成功日志
        console.log(`✅ API请求成功`, {
          url: response.config.url,
          method: response.config.method,
          status: response.status,
          statusText: response.statusText,
          message: processedResponse.data.message,
          data: processedResponse.data.data,
          timestamp: new Date().toLocaleTimeString()
        });
        
        // 缓存GET请求的响应
        if (response.config.method === 'get' && processedResponse.data.success) {
          const cacheKey = this.generateCacheKey(response.config);
          this.cache.set(cacheKey, {
            data: processedResponse.data,
            timestamp: Date.now()
          });
        }
        
        return processedResponse;
      },
      (error) => {
        // 处理错误响应，保留更多错误信息
        // 确保message始终是字符串，避免React渲染错误
        let errorMessage = '请求失败';
        if (error.response?.data) {
          if (typeof error.response.data === 'string') {
            errorMessage = error.response.data;
          } else if (error.response.data.message) {
            errorMessage = error.response.data.message;
          } else if (error.response.data.error) {
            errorMessage = error.response.data.error;
          } else {
            try {
              errorMessage = JSON.stringify(error.response.data);
            } catch (e) {
              errorMessage = '请求失败，无法解析错误信息';
            }
          }
        } else {
          errorMessage = error.message || '请求失败';
        }
        
        // 处理401未授权错误
        if (error.response?.status === 401) {
          console.log('❌ 收到401未授权错误，清除认证信息并跳转到登录页面');
          // 清除本地存储中的认证信息
          localStorage.removeItem('user');
          localStorage.removeItem('isAuthenticated');
          localStorage.removeItem('token');
          localStorage.removeItem('csrfToken');
          // 清除store中的认证信息
          useLogisticsStore.getState().logout();
          // 跳转到登录页面
          window.location.href = '/#/login';
        }
        
        const errorResponse = {
          success: false,
          message: errorMessage,
          status: error.response?.status,
          originalError: error
        };
        
        // 记录API请求失败日志
        console.log(`❌ API请求失败`, {
          url: error.config?.url,
          method: error.config?.method,
          status: error.response?.status,
          statusText: error.response?.statusText,
          message: errorResponse.message,
          errorData: error.response?.data,
          headers: error.response?.headers,
          timestamp: new Date().toLocaleTimeString()
        });
        
        return Promise.reject(errorResponse);
      }
    );
  }

  // 生成缓存键
  private generateCacheKey(config: AxiosRequestConfig): string {
    const url = config.url || '';
    const params = JSON.stringify(config.params || {});
    return `${url}?${params}`;
  }



  // 检查缓存是否有效
  private isCacheValid(cacheItem: CacheItem): boolean {
    return Date.now() - cacheItem.timestamp < this.cacheTTL;
  }

  // 获取CSRF令牌并重试请求
  private async getCsrfTokenAndRetry(config: AxiosRequestConfig): Promise<AxiosRequestConfig> {
    try {
      // 先获取CSRF令牌
      const csrfResponse = await this.axiosInstance.get('/auth/csrf-token');
      if (csrfResponse.data?.success && csrfResponse.data?.csrfToken) {
        const csrfToken = csrfResponse.data.csrfToken;
        
        // 保存CSRF令牌到store
        useLogisticsStore.getState().setCsrfToken(csrfToken);
        console.log(`✅ 成功获取并保存CSRF令牌: ${csrfToken}`);
        
        // 将CSRF令牌添加到原始请求
        config.headers['X-CSRF-Token'] = csrfToken;
        return config;
      }
    } catch (error) {
      console.error('❌ 获取CSRF令牌失败:', error);
    }
    return config;
  }

  // 删除缓存
  clearCache(): void {
    this.cache.clear();
  }

  // 根据URL清除缓存
  clearCacheByUrl(url: string): void {
    for (const [key, _] of this.cache.entries()) {
      if (key.startsWith(url)) {
        this.cache.delete(key);
      }
    }
  }

  // 更新缓存过期时间
  setCacheTTL(ttl: number): void {
    this.cacheTTL = ttl;
  }

  // GET请求（支持缓存）
  async get<T>(url: string, params?: any, options?: { useCache?: boolean }): Promise<ApiResponse<T>> {
    const useCache = options?.useCache !== false;
    
    // 如果启用缓存，尝试从缓存获取
    if (useCache) {
      const cacheKey = this.generateCacheKey({ url, params });
      const cacheItem = this.cache.get(cacheKey);
      
      if (cacheItem && this.isCacheValid(cacheItem)) {
        return cacheItem.data as ApiResponse<T>;
      }
    }
    
    // 生成请求ID
    const requestId = this.generateRequestId(url, 'get');
    // 创建AbortController
    const controller = new AbortController();
    // 存储请求
    this.pendingRequests.set(requestId, controller);

    try {
      // 缓存未命中或已过期，发起请求
      // 当useCache为false时，添加缓存控制头，确保后端返回最新的数据
      const config = useCache ? { params, signal: controller.signal } : { 
        params, 
        headers: { 
          'Cache-Control': 'no-cache', 
          'Pragma': 'no-cache', 
          'Expires': '0' 
        },
        signal: controller.signal
      };
      const response = await this.axiosInstance.get(url, config);
      // 请求成功，从pendingRequests中删除
      this.pendingRequests.delete(requestId);
      return response.data;
    } catch (error) {
      // 请求失败，从pendingRequests中删除
      this.pendingRequests.delete(requestId);
      throw error;
    }
  }

  // 存储所有正在进行的请求
  private pendingRequests: Map<string, AbortController> = new Map();

  // 生成请求ID
  private generateRequestId(url: string, method: string): string {
    return `${method}:${url}:${Date.now()}`;
  }

  // POST请求（写操作，清除相关缓存）
  async post<T>(url: string, data?: any): Promise<ApiResponse<T>> {
    // 生成请求ID
    const requestId = this.generateRequestId(url, 'post');
    // 创建AbortController
    const controller = new AbortController();
    // 存储请求
    this.pendingRequests.set(requestId, controller);

    try {
      // 清除相关缓存
      this.clearCacheByUrl(url.replace(/\/[^/]*$/, '')); // 清除父路径缓存
      // 发送请求，传入signal
      const response = await this.axiosInstance.post(url, data, {
        signal: controller.signal
      });
      // 请求成功，从pendingRequests中删除
      this.pendingRequests.delete(requestId);
      return response.data;
    } catch (error) {
      // 请求失败，从pendingRequests中删除
      this.pendingRequests.delete(requestId);
      throw error;
    }
  }

  // PUT请求（写操作，清除相关缓存）
  async put<T>(url: string, data?: any): Promise<ApiResponse<T>> {
    // 生成请求ID
    const requestId = this.generateRequestId(url, 'put');
    // 创建AbortController
    const controller = new AbortController();
    // 存储请求
    this.pendingRequests.set(requestId, controller);

    try {
      // 清除相关缓存
      this.clearCacheByUrl(url.replace(/\/[^/]*$/, '')); // 清除父路径缓存
      const response = await this.axiosInstance.put(url, data, {
        signal: controller.signal
      });
      // 请求成功，从pendingRequests中删除
      this.pendingRequests.delete(requestId);
      return response.data;
    } catch (error) {
      // 请求失败，从pendingRequests中删除
      this.pendingRequests.delete(requestId);
      throw error;
    }
  }

  // DELETE请求（写操作，清除相关缓存）
  async delete<T>(url: string): Promise<ApiResponse<T>> {
    // 生成请求ID
    const requestId = this.generateRequestId(url, 'delete');
    // 创建AbortController
    const controller = new AbortController();
    // 存储请求
    this.pendingRequests.set(requestId, controller);

    try {
      // 清除相关缓存
      this.clearCacheByUrl(url.replace(/\/[^/]*$/, '')); // 清除父路径缓存
      
      // 确保CSRF令牌存在
      const csrfToken = useLogisticsStore.getState().auth?.csrfToken;
      if (!csrfToken) {
        console.warn('DELETE请求缺少CSRF令牌，尝试获取...');
        try {
          const csrfResponse = await this.get<{ csrfToken: string }>('/auth/csrf-token');
          if (csrfResponse.success && csrfResponse.data?.csrfToken) {
            console.log('成功获取CSRF令牌:', csrfResponse.data.csrfToken);
          }
        } catch (error) {
          console.warn('获取CSRF令牌失败:', error);
        }
      }
      
      const response = await this.axiosInstance.delete(url, {
        signal: controller.signal
      });
      // 请求成功，从pendingRequests中删除
      this.pendingRequests.delete(requestId);
      return response.data;
    } catch (error) {
      // 请求失败，从pendingRequests中删除
      this.pendingRequests.delete(requestId);
      throw error;
    }
  }

  // 文件上传
  async upload<T>(url: string, formData: FormData): Promise<ApiResponse<T>> {
    // 生成请求ID
    const requestId = this.generateRequestId(url, 'upload');
    // 创建AbortController
    const controller = new AbortController();
    // 存储请求
    this.pendingRequests.set(requestId, controller);

    try {
      const response = await this.axiosInstance.post(url, formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
        signal: controller.signal
      });
      // 请求成功，从pendingRequests中删除
      this.pendingRequests.delete(requestId);
      return response.data;
    } catch (error) {
      // 请求失败，从pendingRequests中删除
      this.pendingRequests.delete(requestId);
      throw error;
    }
  }

  // 发送表单数据请求（用于物流API）
  async postForm<T>(url: string, data: any): Promise<LogisticsApiResponse<T>> {
    // 直接使用axios发送请求，不使用实例的baseURL
    const response = await axios.post(url, new URLSearchParams(data), {
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      timeout: 2400000, // 40分钟超时时间（2400秒）
    });
    return response.data;
  }

  // 物流API：创建批量查询任务（通过后端代理）
  async createBatchLogisticsTask(params: Omit<CreateBatchTaskParams, 'appid' | 'outerid'>): Promise<ApiResponse<any>> {
    // 调用后端代理路由，避免CORS问题
    return this.post<any>('/logistics-proxy/create', {
      ...params,
      // 不再重复调用getCarrierCode，因为前端已经在store.ts中转换过了
      kdgs: params.kdgs
    });
  }

  // 物流API：获取批量查询结果（通过后端代理）
  async getBatchLogisticsResult(params: Omit<GetBatchResultParams, 'appid' | 'outerid'>): Promise<ApiResponse<BatchResultData>> {
    // 调用后端代理路由，避免CORS问题
    return this.post<BatchResultData>('/logistics-proxy/select', params);
  }

  // 物流API：获取单个查询结果（通过后端代理）
  async getSingleLogisticsResult(params: GetSingleResultParams): Promise<ApiResponse<LogisticsData>> {
    // 调用后端代理路由，避免CORS问题
    return this.post<LogisticsData>('/logistics-proxy/query', {
      ...params,
      // 不再重复调用getCarrierCode，因为前端已经在store.ts中转换过了
      kdgs: params.kdgs
    });
  }

  // 物流API：查询物流信息并同步到数据库
  async queryAndSyncLogistics(params: { kddhs: string; kdgs?: string; customer_name?: string; department_key?: string; phone?: string; isManualRefresh?: boolean }): Promise<ApiResponse<{ order: any; logisticsInfo: any }>> {
    // ✅ 修复：不再重复调用getCarrierCode，直接使用前端传递的代码
    // 因为前端已经在Admin.tsx中使用CARRIER_NAME_TO_CODE将名称转换为代码了
    return this.axiosInstance.post<ApiResponse<{ order: any; logisticsInfo: any }>>('/logistics-proxy/query-and-sync', {
      ...params,
      phone: params.phone
    }, {
      timeout: 2400000 // 40分钟超时时间（2400秒）
    }).then(response => response.data);
  }

  // 异步物流查询：创建查询任务
  async queryAndSync(orderId: number): Promise<ApiResponse<{ status: string; taskId?: string }>> {
    return this.post<{ status: string; taskId?: string }>(`/orders/${orderId}/query-and-sync`, {});
  }

  // 异步物流查询：获取任务进度
  async getOrderProgress(taskId: string): Promise<ApiResponse<any>> {
    return this.get(`/orders/progress/${taskId}`);
  }
  
  // 更新物流API配置
  updateLogisticsConfig(config: Partial<{ appid: number; outerid: string }>): void {
    this.logisticsConfig = { ...this.logisticsConfig, ...config };
  }

  // 物流API：访问接口账户
  getLogisticsAccountUrl(appid: number, outerid: string): string {
    return `http://yun.zhuzhufanli.com/mini/welcome/?appid=${appid}&outerid=${outerid}`;
  }

  // 用户API：获取所有用户
  async getAllUsers(): Promise<{ success: boolean; data?: any }> {
    return this.get('/users');
  }

  // 用户API：创建用户
  async createUser(userData: any): Promise<{ success: boolean; data?: any }> {
    return this.post('/users', userData);
  }

  // 用户API：更新用户
  async updateUser(userId: number, userData: any): Promise<{ success: boolean; data?: any }> {
    return this.put(`/users/${userId}`, userData);
  }

  // 用户API：删除用户
  async deleteUser(userId: number): Promise<{ success: boolean; data?: any }> {
    return this.delete(`/users/${userId}`);
  }

  // 订单API：批量删除订单（永久删除）
  async batchDeleteOrders(ids: number[]): Promise<{ success: boolean; message?: string; data?: any }> {
    return this.post('/orders/batch-delete', { ids });
  }

  // 订单API：批量归档订单（软删除）
  async batchArchiveOrders(ids: number[]): Promise<{ success: boolean; message?: string; data?: any }> {
    return this.post('/orders/batch-archive', { ids });
  }

  // 操作日志API：创建操作日志
  async createOperationLog(logData: any): Promise<{ success: boolean; data?: any }> {
    return this.post('/operation-logs', logData);
  }

  // 操作日志API：创建登出日志（公开接口，无需认证）
  async createLogoutLog(logData: any): Promise<{ success: boolean; data?: any }> {
    return this.post('/operation-logs/logout', logData);
  }

  // 订单API：从文件导入订单
  async importOrdersFromFile(file: File): Promise<{ success: boolean; data?: any; message?: string; error?: string }> {
    const formData = new FormData();
    formData.append('file', file);

    const response = await fetch('/api/public/orders/import/file', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${localStorage.getItem('token') || ''}`
      },
      body: formData,
    });

    if (!response.ok) {
      const errorData = await response.json();
      throw new Error(errorData.message || errorData.error || '文件上传失败');
    }

    return await response.json();
  }

  // 任务API：手动刷新物流信息
  async triggerManualRefresh(): Promise<{ success: boolean; data?: any; message?: string; error?: string }> {
    return this.post('/tasks/refresh', {
      triggered_by: useLogisticsStore.getState().auth.user?.username || 'admin',
      ip_address: '127.0.0.1'
    });
  }

  async getImportProgress(taskId?: number): Promise<{ success: boolean; data?: any }> {
    const url = taskId ? `/tasks/progress/${taskId}` : '/tasks/progress';
    return this.get(url, undefined, { useCache: false });
  }

  async cancelImport(taskId: number): Promise<{ success: boolean; message?: string; data?: any }> {
    const username = useLogisticsStore.getState().auth.user?.username || 'unknown';
    return this.post(`/tasks/cancel/${taskId}`, {
      cancelled_by: username
    });
  }

  // 订单API：获取客户/项目待发货数量
  async getCustomersWithPendingCount(): Promise<{ success: boolean; data?: any }> {
    return this.get('/public/orders/customers/pending-count');
  }

  async getFailedImportOrders(taskId: number): Promise<{ success: boolean; data?: any }> {
    return this.get(`/orders/import-failed-orders?taskId=${taskId}`);
  }

  async getFailedExportRecords(params: {
    page?: number;
    pageSize?: number;
    searchText?: string;
    taskId?: number;
    status?: string;
    startDate?: string;
    endDate?: string;
  }): Promise<{ success: boolean; data?: { records: any[]; total: number }; message?: string }> {
    const queryParams = new URLSearchParams();
    if (params.page) queryParams.append('page', String(params.page));
    if (params.pageSize) queryParams.append('pageSize', String(params.pageSize));
    if (params.searchText) queryParams.append('searchText', params.searchText);
    if (params.taskId) queryParams.append('taskId', String(params.taskId));
    if (params.status) queryParams.append('status', params.status);
    if (params.startDate) queryParams.append('startDate', params.startDate);
    if (params.endDate) queryParams.append('endDate', params.endDate);
    return this.get(`/failed-export-records?${queryParams.toString()}`);
  }

  async getFailedExportStatistics(): Promise<{ success: boolean; data?: any }> {
    return this.get('/failed-export-records/statistics');
  }

  async deleteFailedExportRecord(id: number): Promise<{ success: boolean; message?: string }> {
    return this.delete(`/failed-export-records/${id}`);
  }

  async batchDeleteFailedExportRecords(ids: number[]): Promise<{ success: boolean; message?: string }> {
    return this.post('/failed-export-records/batch-delete', { ids });
  }

  async permanentDeleteFailedExportRecord(id: number): Promise<{ success: boolean; message?: string }> {
    return this.delete(`/failed-export-records/${id}/permanent`);
  }

  async batchPermanentDeleteFailedExportRecords(ids: number[]): Promise<{ success: boolean; message?: string }> {
    return this.post('/failed-export-records/batch-permanent-delete', { ids });
  }
}

// 创建API实例
export const apiService = new ApiService();