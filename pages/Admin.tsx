import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useLogisticsStore } from '../services/store';
import { Trash2, Upload, Terminal, FileText, Settings, Database, ShieldAlert, Users, UserPlus, X, Lock, Search, CheckSquare, Square, Archive, FileX, Download, AlertCircle, Filter, ChevronLeft, ChevronRight } from 'lucide-react';
import { OrderStatus, DEPARTMENTS, Order, WarningStatus, ORDER_STATUS_MAP, WARNING_STATUS_MAP, User, Role, OperationLog, OperationType, TargetType, CARRIER_CODES } from '../types';
import { generateImportTemplate } from '../utils/fileParser';
import { apiService } from '../services/api';
import * as XLSX from 'xlsx';

// 使用从 types.ts 导入的完整快递公司映射表
const CARRIER_NAME_TO_CODE = CARRIER_CODES;

export const Admin: React.FC = () => {
  const { orders, deleteOrder, restoreOrder, hardDeleteOrder, importOrders, isAdmin, users, fetchAllUsers, createUser, deleteUser, fetchAllOrders, batchDeleteOrders, permanentDeleteOrders } = useLogisticsStore();
  const operationLogs = useLogisticsStore(state => state.operationLogs);
  const isLoadingUsers = useLogisticsStore(state => state.loading.fetchAllUsers);
  const isBatchDeleting = useLogisticsStore(state => state.loading.batchDeleteOrders);
  const [activeTab, setActiveTab] = useState<'manage' | 'import' | 'system' | 'config' | 'users' | 'failedExports'>('manage');

  const [newUser, setNewUser] = useState({
      username: '',
      password: '',
      email: '',
      role: Role.USER
  });
  const [showCreateUserForm, setShowCreateUserForm] = useState(false);
  const [userFormError, setUserFormError] = useState('');
  const [userFormSuccess, setUserFormSuccess] = useState('');
  const [loadingCreateUser, setLoadingCreateUser] = useState(false);
  
  const [loadingLogs, setLoadingLogs] = useState(false);
  const logUpdateIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const [hasMoreLogs, setHasMoreLogs] = useState(true);
  
  const [importStatus, setImportStatus] = useState({ message: '', type: '' as 'success' | 'error' | 'warning' | '' });
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const [cancellingImport, setCancellingImport] = useState(false);
  
  const [importProgress, setImportProgress] = useState<{
    taskId: number | null;
    status: string;
    progressPercent: number;
    phase: string;
    totalOrders: number;
    successOrders: number;
    failedOrders: number;
    skippedOrders: number;
    errorMessage: string | null;
    durationSeconds: number;
    startedAt: string | null;
    completedAt: string | null;
  } | null>(null);
  const importPollingRef = useRef<NodeJS.Timeout | null>(null);
  
  const [refreshStatus, setRefreshStatus] = useState({ message: '', type: '' as 'success' | 'error' | '' });
  const [loadingRefresh, setLoadingRefresh] = useState(false);
  const [loadingMoreLogs, setLoadingMoreLogs] = useState(false);

  const [config, setConfig] = useState({
      apiEndpoint: 'http://localhost:8080/api/v1',
      wsEndpoint: 'ws://localhost:8080/stream',
      dataSource: 'local_mock',
      apiKey: 'sk_live_***********',
      autoSync: true
  });

  // 搜索和筛选状态
  const [searchText, setSearchText] = useState('');
  const [dateFilter, setDateFilter] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [customerFilter, setCustomerFilter] = useState('all');
  const [customersWithPending, setCustomersWithPending] = useState<{ customer_name: string; pending_count: number }[]>([]);
  const [loadingCustomers, setLoadingCustomers] = useState(false);

  // 获取唯一客户名称列表
  const uniqueCustomers = [...new Set(orders.filter(o => !o.is_archived).map(o => o.customer_name).filter(Boolean))].sort();

  // 获取客户待发货数量
  const fetchCustomersWithPending = useCallback(async () => {
    setLoadingCustomers(true);
    try {
      const response = await apiService.getCustomersWithPendingCount();
      if (response.success && response.data) {
        console.log('获取到客户待发货数量:', response.data);
        setCustomersWithPending(response.data);
      }
    } catch (error) {
      console.error('获取客户待发货数量失败:', error);
    } finally {
      setLoadingCustomers(false);
    }
  }, []);

  // 组件挂载时获取客户待发货数量
  useEffect(() => {
    fetchCustomersWithPending();
  }, [fetchCustomersWithPending]);

  // 组件挂载时获取订单数据
  useEffect(() => {
    fetchAllOrders();
  }, []);

  // 当订单列表更新时，重新获取客户待发货数量
  useEffect(() => {
    // 延迟更新，避免频繁请求
    const timer = setTimeout(() => {
      fetchCustomersWithPending();
    }, 1000);
    return () => clearTimeout(timer);
  }, [orders, fetchCustomersWithPending]);

  // 批量删除状态
  const [selectedOrders, setSelectedOrders] = useState<number[]>([]);
  const [selectAll, setSelectAll] = useState(false);
  const [batchDeleteStatus, setBatchDeleteStatus] = useState({ message: '', type: '' as 'success' | 'error' | '' });
  const [deleteMode, setDeleteMode] = useState<'currentPage' | 'allFiltered'>('currentPage');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  // 回收站批量操作状态
  const [selectedArchivedOrders, setSelectedArchivedOrders] = useState<number[]>([]);
  const [selectAllArchived, setSelectAllArchived] = useState(false);
  const [batchArchiveStatus, setBatchArchiveStatus] = useState({ message: '', type: '' as 'success' | 'error' | '' });

  // 分页状态
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize] = useState(50);

  // 计算每个客户的完成统计和最新上传时间
  const customerStatsMap = React.useMemo(() => {
    const map = new Map<string, { total: number; completed: number; latestDate: string }>();
    orders.filter(o => !o.is_archived).forEach(o => {
      const existing = map.get(o.customer_name) || { total: 0, completed: 0, latestDate: '' };
      existing.total++;
      if (o.status === OrderStatus.DELIVERED || o.status === OrderStatus.AGENT_PICKUP || o.status === OrderStatus.RETURNED) {
        existing.completed++;
      }
      const orderDate = new Date(o.created_at);
      if (!existing.latestDate || orderDate > new Date(existing.latestDate)) {
        existing.latestDate = o.created_at;
      }
      map.set(o.customer_name, existing);
    });
    return map;
  }, [orders]);

  // 日期筛选选项
  const dateOptions = [
    { value: 'all', label: '所有日期' },
    { value: 'today', label: '今天' },
    { value: 'week', label: '近7天' },
    { value: 'month', label: '近30天' },
    { value: 'custom', label: '自定义' }
  ];

  // 日期筛选逻辑 - 基于计划发货日（导入订单中的发货时间字段）
  const isDateInRange = (order: Order) => {
    // 优先使用计划发货日，其次使用下单日期，最后使用创建时间
    const shipDateStr = order.details?.planned_ship_date || order.details?.order_date || order.created_at;
    if (!shipDateStr) return false;
    
    const orderDate = new Date(shipDateStr);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    switch (dateFilter) {
      case 'today':
        return orderDate.toDateString() === today.toDateString();
      case 'week':
        const weekAgo = new Date();
        weekAgo.setDate(weekAgo.getDate() - 7);
        return orderDate >= weekAgo;
      case 'month':
        const monthAgo = new Date();
        monthAgo.setDate(monthAgo.getDate() - 30);
        return orderDate >= monthAgo;
      case 'custom':
        if (!startDate || !endDate) return true;
        const start = new Date(startDate);
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        return orderDate >= start && orderDate <= end;
      default:
        return true;
    }
  };

  // 筛选逻辑
  const filteredOrders = orders.filter(order => {
    if (order.is_archived) return false;
    
    // 搜索筛选
    const searchLower = searchText.toLowerCase();
    const matchesSearch = !searchText || 
      order.order_number.toLowerCase().includes(searchLower) ||
      (order.details?.recipient && order.details.recipient.toLowerCase().includes(searchLower)) ||
      (order.customer_name && order.customer_name.toLowerCase().includes(searchLower));
    
    // 客户/项目筛选
    const matchesCustomer = customerFilter === 'all' || order.customer_name === customerFilter;
    
    // 日期筛选
    const matchesDate = isDateInRange(order);
    
    return matchesSearch && matchesCustomer && matchesDate;
  });

  const archivedOrders = orders.filter(o => o.is_archived);
  const activeOrders = orders.filter(o => !o.is_archived);

  const fetchUsers = useCallback(async () => {
    if (!isAdmin()) {
      return;
    }
    
    try {
      await fetchAllUsers();
    } catch (error) {
      console.error('获取用户列表失败:', error);
      setUserFormError('获取用户列表失败');
    }
  }, [isAdmin, fetchAllUsers]);
  
  const fetchLogs = useCallback(async (loadMore: boolean = false) => {
    console.log('Fetching logs...', { loadMore, currentLogsCount: operationLogs.length });
    
    if (loadMore) {
      setLoadingMoreLogs(true);
    } else {
      setLoadingLogs(true);
    }
    
    try {
      const offset = loadMore ? operationLogs.length : 0;
      const limit = 50;
      
      const result = await useLogisticsStore.getState().fetchOperationLogs({
        page: Math.floor(offset / limit) + 1,
        limit: limit
      });
      console.log('Logs fetched:', result);
      
      if (result.success && result.data) {
        const newLogs = result.data.logs || [];
        const pagination = result.data.pagination || { total: 0 };
        
        if (loadMore) {
          useLogisticsStore.setState((state) => ({
            operationLogs: [...state.operationLogs, ...newLogs]
          }));
        } else {
          useLogisticsStore.setState({
            operationLogs: newLogs
          });
        }
        
        setHasMoreLogs(operationLogs.length + newLogs.length < pagination.total);
      }
    } catch (error) {
      console.error('获取操作日志失败:', error);
    } finally {
      setLoadingLogs(false);
      setLoadingMoreLogs(false);
    }
  }, [operationLogs.length]);
  
  const getOperationColor = (operationType: OperationType) => {
    switch (operationType) {
      case OperationType.CREATE: return 'text-green-400';
      case OperationType.UPDATE: return 'text-blue-400';
      case OperationType.DELETE:
      case OperationType.ARCHIVE: return 'text-red-400';
      case OperationType.LOGIN:
      case OperationType.LOGOUT: return 'text-yellow-400';
      case OperationType.EXPORT:
      case OperationType.IMPORT: return 'text-purple-400';
      default: return 'text-gray-400';
    }
  };
  
  const getTargetTypeDisplayName = (targetType: TargetType) => {
    switch (targetType) {
      case TargetType.ORDER: return '订单';
      case TargetType.USER: return '用户';
      case TargetType.SYSTEM: return '系统';
      case TargetType.DEPARTMENT: return '部门';
      default: return targetType;
    }
  };

  const getOperationDisplayName = (operationType: OperationType) => {
    switch (operationType) {
      case OperationType.CREATE: return '创建';
      case OperationType.UPDATE: return '更新';
      case OperationType.DELETE: return '删除';
      case OperationType.ARCHIVE: return '归档';
      case OperationType.RESTORE: return '恢复';
      case OperationType.IMPORT: return '导入';
      case OperationType.EXPORT: return '导出';
      case OperationType.LOGIN: return '登录';
      case OperationType.LOGOUT: return '登出';
      default: return operationType;
    }
  };

  const validateUsername = (username: string): { isValid: boolean; message?: string } => {
    if (!username) return { isValid: false, message: '用户名不能为空' };
    if (username.length < 3 || username.length > 50) return { isValid: false, message: '用户名长度必须在3-50个字符之间' };
    if (!/^[a-zA-Z0-9_]+$/.test(username)) return { isValid: false, message: '用户名只能包含字母、数字和下划线' };
    return { isValid: true };
  };

  const validatePassword = (password: string): { isValid: boolean; message?: string } => {
    if (!password) return { isValid: false, message: '密码不能为空' };
    if (password.length < 6) return { isValid: false, message: '密码长度必须至少为6个字符' };
    if (!/[a-z]/.test(password)) return { isValid: false, message: '密码必须包含至少一个小写字母' };
    if (!/[A-Z]/.test(password)) return { isValid: false, message: '密码必须包含至少一个大写字母' };
    if (!/[0-9]/.test(password)) return { isValid: false, message: '密码必须包含至少一个数字' };
    return { isValid: true };
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!isAdmin()) {
      setUserFormError('只有管理员才能创建用户');
      return;
    }
    
    const usernameValidation = validateUsername(newUser.username);
    if (!usernameValidation.isValid) {
      setUserFormError(usernameValidation.message || '用户名不符合要求');
      return;
    }
    
    const passwordValidation = validatePassword(newUser.password);
    if (!passwordValidation.isValid) {
      setUserFormError(passwordValidation.message || '密码不符合要求');
      return;
    }
    
    try {
      setLoadingCreateUser(true);
      setUserFormError('');
      setUserFormSuccess('');
      
      const result = await createUser({
        username: newUser.username,
        password: newUser.password,
        email: newUser.email,
        role: newUser.role
      });
      
      if (result.success) {
        setNewUser({ username: '', password: '', email: '', role: Role.USER });
        fetchLogs();
        setUserFormSuccess('用户创建成功');
        
        setTimeout(() => {
          setShowCreateUserForm(false);
          setUserFormSuccess('');
        }, 2000);
      } else {
        setUserFormError(result.message || '创建用户失败');
      }
    } catch (error) {
      console.error('创建用户失败:', error);
      setUserFormError('创建用户失败');
    } finally {
      setLoadingCreateUser(false);
    }
  };

  const handleManualRefresh = async () => {
    if (!isAdmin()) {
      setRefreshStatus({ message: '只有管理员才能手动刷新物流信息', type: 'error' });
      return;
    }
    
    try {
      setLoadingRefresh(true);
      setRefreshStatus({ message: '正在刷新物流信息...', type: '' });
      
      const result = await apiService.triggerManualRefresh();
      
      if (result.success) {
        setRefreshStatus({ message: '物流信息刷新成功', type: 'success' });
        await fetchAllOrders();
        
        setTimeout(() => {
          setRefreshStatus({ message: '', type: '' });
        }, 3000);
      } else {
        setRefreshStatus({ message: result.message || '刷新失败', type: 'error' });
      }
    } catch (error) {
      console.error('手动刷新失败:', error);
      setRefreshStatus({ message: '刷新失败，请稍后重试', type: 'error' });
    } finally {
      setLoadingRefresh(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'users' && isAdmin()) {
      fetchUsers();
    }
  }, [activeTab, isAdmin, fetchUsers]);
  
  useEffect(() => {
    const { operationLogs, addOperationLog } = useLogisticsStore.getState();
    
    if (operationLogs.length === 0) {
      const mockLogs: OperationLog[] = [
        {
          id: 1,
          username: 'admin',
          operation_type: OperationType.LOGIN,
          target_type: TargetType.SYSTEM,
          target_id: 'system_login',
          details: {
            description: '管理员登录系统',
            ip_address: '127.0.0.1',
            user_agent: 'Mozilla/5.0'
          },
          created_at: new Date(Date.now() - 3600000).toISOString()
        }
      ];
      
      mockLogs.forEach(log => addOperationLog(log));
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'system') {
      setHasMoreLogs(true);
      fetchLogs(false);
      
      const interval = setInterval(() => fetchLogs(false), 3000);
      logUpdateIntervalRef.current = interval;
    } else {
      if (logUpdateIntervalRef.current) {
        clearInterval(logUpdateIntervalRef.current);
        logUpdateIntervalRef.current = null;
      }
    }
    
    return () => {
      if (logUpdateIntervalRef.current) {
        clearInterval(logUpdateIntervalRef.current);
        logUpdateIntervalRef.current = null;
      }
    };
  }, [activeTab]);

  const stopImportPolling = useCallback(() => {
    if (importPollingRef.current) {
      clearInterval(importPollingRef.current);
      importPollingRef.current = null;
    }
  }, []);

  const pollImportProgress = useCallback((taskId: number) => {
    stopImportPolling();
    const poll = async () => {
      try {
        const result = await apiService.getImportProgress(taskId);
        if (result.success && result.data) {
          const d = result.data;
          setImportProgress({
            taskId: d.id,
            status: d.status,
            progressPercent: d.progress_percent,
            phase: d.phase,
            totalOrders: d.total_orders,
            successOrders: d.success_orders,
            failedOrders: d.failed_orders,
            skippedOrders: d.skipped_orders,
            errorMessage: d.error_message,
            durationSeconds: d.duration_seconds,
            startedAt: d.started_at,
            completedAt: d.completed_at,
          });
          if (d.status === 'success' || d.status === 'failed' || d.status === 'cancelled') {
            stopImportPolling();
            if (d.status === 'success') {
              setImportStatus({
                message: `导入完成！成功 ${d.success_orders} 个，失败 ${d.failed_orders} 个，跳过 ${d.skipped_orders} 个，耗时 ${d.duration_seconds}秒`,
                type: 'success',
              });
              fetchAllOrders();
            } else if (d.status === 'failed') {
              setImportStatus({
                message: `导入失败: ${d.error_message || '未知错误'}`,
                type: 'error',
              });
            }
            setIsProcessing(false);
            localStorage.removeItem('import_task_id');
          }
        }
      } catch (e) {
        console.error('轮询导入进度失败:', e);
      }
    };
    poll();
    importPollingRef.current = setInterval(poll, 3000);
  }, [stopImportPolling, fetchAllOrders]);

  useEffect(() => {
    const savedTaskId = localStorage.getItem('import_task_id');
    if (savedTaskId) {
      const taskId = parseInt(savedTaskId, 10);
      if (!isNaN(taskId)) {
        setIsProcessing(true);
        pollImportProgress(taskId);
      }
    }
    return () => {
      stopImportPolling();
    };
  }, [pollImportProgress, stopImportPolling]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    setIsProcessing(true);
    setImportStatus({ message: '正在上传文件...', type: '' });
    setImportProgress(null);
    stopImportPolling();
    
    try {
      const result = await apiService.importOrdersFromFile(file);
      
      if (!result.success) {
        throw new Error(result.message || result.error || '文件上传失败');
      }
      
      const { taskId, message } = result.data || {};
      
      if (taskId) {
        localStorage.setItem('import_task_id', String(taskId));
        pollImportProgress(taskId);
      } else {
        const { successCount, errorCount, errors, parseErrors } = result.data || {};
        if (parseErrors && parseErrors.length > 0) {
          const errorMessages = parseErrors.map((err: any) => `${err.row}行: ${err.message}`).join('\n');
          setImportStatus({ message: `导入完成，但发现 ${parseErrors.length} 个解析错误:\n${errorMessages}`, type: 'warning' });
        } else if (errorCount > 0) {
          const errorMessages = errors.map((err: any) => `${err.index + 1}行: ${err.error}`).join('\n');
          setImportStatus({ message: `导入完成，成功 ${successCount} 个，失败 ${errorCount} 个:\n${errorMessages}`, type: 'warning' });
        } else {
          setImportStatus({ message: `导入成功，共 ${successCount} 个订单`, type: 'success' });
        }
        await fetchAllOrders();
        setIsProcessing(false);
      }
    } catch (error) {
      const errorMessage = (error as Error).message;
      setImportStatus({ message: `导入失败: ${errorMessage}`, type: 'error' });
      setIsProcessing(false);
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };
  
  const handleImportClick = () => {
    fileInputRef.current?.click();
  };

  const handleCancelImport = async () => {
    if (!importProgress?.taskId) return;
    
    setShowCancelConfirm(false);
    setCancellingImport(true);
    
    try {
      const result = await apiService.cancelImport(importProgress.taskId);
      
      if (result.success) {
        setImportProgress(prev => prev ? {
          ...prev,
          status: 'cancelled',
          errorMessage: `导入已取消（操作人: ${result.data?.cancelled_by || 'unknown'}）`
        } : null);
        
        stopImportPolling();
        
        await apiService.createOperationLog({
          operation_type: 'cancel',
          target_type: 'task',
          target_id: String(importProgress.taskId),
          details: {
            description: '取消批量导入任务',
            task_name: result.data?.task_name || '导入任务',
            progress_at_cancel: result.data?.progress_at_cancel || 0,
            success_at_cancel: result.data?.success_at_cancel || 0,
            failed_at_cancel: result.data?.failed_at_cancel || 0,
            cancelled_by: result.data?.cancelled_by || 'unknown'
          }
        });
        
        setImportStatus({ message: '导入已取消', type: 'warning' });
      } else {
        setImportStatus({ message: result.message || '取消失败', type: 'error' });
      }
    } catch (error) {
      setImportStatus({ message: `取消失败: ${(error as Error).message}`, type: 'error' });
    } finally {
      setCancellingImport(false);
    }
  };

  // 批量删除相关处理函数
  const handleSelectOrder = (orderId: number) => {
    setSelectedOrders(prev => 
      prev.includes(orderId) 
        ? prev.filter(id => id !== orderId)
        : [...prev, orderId]
    );
  };

  const handleSelectAll = () => {
    if (selectAll) {
      setSelectedOrders([]);
    } else {
      setSelectedOrders(filteredOrders.map(o => o.id));
    }
    setSelectAll(!selectAll);
  };

  const handleBatchDelete = async () => {
    if (selectedOrders.length === 0) {
      setBatchDeleteStatus({ message: '请先选择要删除的订单', type: 'error' });
      return;
    }

    setShowDeleteConfirm(true);
  };

  const handleConfirmDelete = async () => {
    setShowDeleteConfirm(false);
    setBatchDeleteStatus({ message: '', type: '' });
    
    const count = deleteMode === 'allFiltered' ? filteredOrders.length : selectedOrders.length;
    const result = deleteMode === 'allFiltered' 
      ? await permanentDeleteOrders([], 'allFiltered')
      : await permanentDeleteOrders(selectedOrders);
    
    if (result.success) {
      setBatchDeleteStatus({ message: result.message, type: 'success' });
      setSelectedOrders([]);
      setSelectAll(false);
      fetchAllOrders();
      setTimeout(() => setBatchDeleteStatus({ message: '', type: '' }), 5000);
    } else {
      setBatchDeleteStatus({ message: result.message, type: 'error' });
    }
  };

  const handleBatchArchive = async () => {
    if (selectedOrders.length === 0) {
      setBatchDeleteStatus({ message: '请先选择要归档的订单', type: 'error' });
      return;
    }

    setShowDeleteConfirm(true);
  };

  const handleConfirmArchive = async () => {
    setShowDeleteConfirm(false);
    setBatchDeleteStatus({ message: '', type: '' });
    
    const result = deleteMode === 'allFiltered'
      ? await batchDeleteOrders([], 'allFiltered')
      : await batchDeleteOrders(selectedOrders);
    
    if (result.success) {
      setBatchDeleteStatus({ message: result.message, type: 'success' });
      setSelectedOrders([]);
      setSelectAll(false);
      fetchAllOrders();
      setTimeout(() => setBatchDeleteStatus({ message: '', type: '' }), 5000);
    } else {
      setBatchDeleteStatus({ message: result.message, type: 'error' });
    }
  };

  // 回收站批量操作相关处理函数
  const handleSelectArchivedOrder = (orderId: number) => {
    setSelectedArchivedOrders(prev => 
      prev.includes(orderId) 
        ? prev.filter(id => id !== orderId)
        : [...prev, orderId]
    );
  };

  const handleSelectAllArchived = () => {
    if (selectAllArchived) {
      setSelectedArchivedOrders([]);
    } else {
      setSelectedArchivedOrders(archivedOrders.map(o => o.id));
    }
    setSelectAllArchived(!selectAllArchived);
  };

  const handleBatchRestore = async () => {
    if (selectedArchivedOrders.length === 0) {
      setBatchArchiveStatus({ message: '请先选择要还原的订单', type: 'error' });
      return;
    }

    if (!window.confirm(`确定要还原选中的 ${selectedArchivedOrders.length} 个订单吗？`)) {
      return;
    }

    setBatchArchiveStatus({ message: '', type: '' });
    let successCount = 0;
    let failedCount = 0;

    for (const id of selectedArchivedOrders) {
      const result = await restoreOrder(id);
      if (result.success) {
        successCount++;
      } else {
        failedCount++;
      }
    }

    if (failedCount === 0) {
      setBatchArchiveStatus({ message: `成功还原 ${successCount} 个订单`, type: 'success' });
      setSelectedArchivedOrders([]);
      setSelectAllArchived(false);
      setTimeout(() => setBatchArchiveStatus({ message: '', type: '' }), 3000);
    } else {
      setBatchArchiveStatus({ message: `还原完成：成功 ${successCount} 个，失败 ${failedCount} 个`, type: 'error' });
    }
  };

  const handleBatchHardDelete = async () => {
    if (selectedArchivedOrders.length === 0) {
      setBatchArchiveStatus({ message: '请先选择要彻底删除的订单', type: 'error' });
      return;
    }

    if (!window.confirm(`确定要彻底删除选中的 ${selectedArchivedOrders.length} 个订单吗？此操作不可恢复！`)) {
      return;
    }

    setBatchArchiveStatus({ message: '', type: '' });
    let successCount = 0;
    let failedCount = 0;

    for (const id of selectedArchivedOrders) {
      const result = await hardDeleteOrder(id);
      if (result.success) {
        successCount++;
      } else {
        failedCount++;
      }
    }

    if (failedCount === 0) {
      setBatchArchiveStatus({ message: `成功彻底删除 ${successCount} 个订单`, type: 'success' });
      setSelectedArchivedOrders([]);
      setSelectAllArchived(false);
      setTimeout(() => setBatchArchiveStatus({ message: '', type: '' }), 3000);
    } else {
      setBatchArchiveStatus({ message: `删除完成：成功 ${successCount} 个，失败 ${failedCount} 个`, type: 'error' });
    }
  };

  // 添加进度条状态管理
  const [isProcessing, setIsProcessing] = useState(false);

  return (
    <div className="p-6 h-full flex flex-col font-sans overflow-hidden">
      {/* 取消导入确认对话框 */}
      {showCancelConfirm && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
          <div className="bg-slate-800 border border-slate-600 rounded-lg p-6 max-w-md shadow-2xl">
            <div className="flex items-center space-x-3 mb-4">
              <div className="w-10 h-10 bg-yellow-600 rounded-full flex items-center justify-center">
                <svg className="w-6 h-6 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                </svg>
              </div>
              <h3 className="text-xl font-bold text-white">确认取消导入</h3>
            </div>
            <p className="text-slate-300 mb-6">
              确定要取消当前正在进行的导入任务吗？取消后已导入的数据将被保留，但剩余数据将不再导入。
            </p>
            <div className="flex justify-end space-x-3">
              <button
                onClick={() => setShowCancelConfirm(false)}
                className="bg-slate-600 text-white px-4 py-2 rounded font-bold hover:bg-slate-500 transition"
              >
                继续导入
              </button>
              <button
                onClick={handleCancelImport}
                className="bg-red-600 text-white px-4 py-2 rounded font-bold hover:bg-red-500 transition"
              >
                确认取消
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 批量删除/归档确认对话框 */}
      {showDeleteConfirm && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50">
          <div className="bg-slate-800 border border-slate-600 rounded-lg p-6 max-w-md shadow-2xl">
            <div className="flex items-center space-x-3 mb-4">
              <div className="w-10 h-10 bg-red-600 rounded-full flex items-center justify-center">
                <Trash2 className="w-6 h-6 text-white" />
              </div>
              <h3 className="text-xl font-bold text-white">确认批量操作</h3>
            </div>
            <p className="text-slate-300 mb-4">
              {deleteMode === 'allFiltered' 
                ? `确定要对全部 ${filteredOrders.length} 个订单执行操作吗？此操作不可撤销。`
                : `确定要对选中的 ${selectedOrders.length} 个订单执行操作吗？此操作不可撤销。`
              }
            </p>
            <div className="bg-red-900/30 border border-red-500/50 rounded p-3 mb-6">
              <p className="text-red-400 text-sm">
                ⚠️ 警告：此操作将直接从数据库中删除订单数据，无法恢复！
              </p>
            </div>
            <div className="flex justify-end space-x-3">
              <button
                onClick={() => setShowDeleteConfirm(false)}
                className="bg-slate-600 text-white px-4 py-2 rounded font-bold hover:bg-slate-500 transition"
              >
                取消
              </button>
              <button
                onClick={handleConfirmDelete}
                disabled={isBatchDeleting}
                className="bg-red-600 text-white px-4 py-2 rounded font-bold hover:bg-red-500 transition disabled:opacity-50 disabled:cursor-not-allowed flex items-center space-x-2"
              >
                {isBatchDeleting && (
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                )}
                <span>{isBatchDeleting ? '删除中...' : '确认删除'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex items-center space-x-3 mb-6 flex-shrink-0">
        <Terminal className="text-cyan-400" size={24} />
        <h2 className="text-2xl font-bold text-white tracking-widest font-mono">数据中台 // DATA CENTER</h2>
      </div>
      
      {/* Tabs */}
      <div className="flex space-x-1 border-b border-slate-700 mb-6 flex-shrink-0">
        {
          [
            {id: 'manage', label: '数据维护', icon: <Database size={14} className="mr-1"/>},
            {id: 'import', label: '批量导入', icon: <Upload size={14} className="mr-1"/>},
            {id: 'failedExports', label: '导出失败记录', icon: <FileX size={14} className="mr-1"/>},
            {id: 'users', label: '用户管理', icon: <Users size={14} className="mr-1"/>},
            {id: 'system', label: '系统日志', icon: <FileText size={14} className="mr-1"/>},
            {id: 'config', label: '系统设置', icon: <Settings size={14} className="mr-1"/>}
          ].map(tab => (
            <button 
              key={tab.id}
              className={`pb-2 px-4 text-sm font-bold tracking-wider transition-colors font-mono flex items-center ${activeTab === tab.id ? 'border-b-2 border-cyan-400 text-cyan-400 bg-cyan-900/10' : 'text-slate-500 hover:text-slate-300 hover:bg-slate-800'}`}
              onClick={() => setActiveTab(tab.id as any)}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))
        }
      </div>

      {/* Content Area */}
      <div className="tech-card tech-border p-6 flex-1 overflow-y-auto relative min-h-0">
        {/* Tab 1: Manage */}
        {activeTab === 'manage' && (
          <div className="h-full flex flex-col">
            <div className="mb-4 flex justify-between items-center flex-shrink-0">
              <div className="flex items-center gap-4">
                <h3 className="font-bold text-slate-300 font-mono">活跃订单列表 ({activeOrders.length})</h3>
                <button
                  onClick={handleManualRefresh}
                  disabled={loadingRefresh}
                  className={`flex items-center gap-2 px-3 py-1.5 text-xs font-bold font-mono border transition-all ${
                    loadingRefresh
                      ? 'bg-slate-800 border-slate-700 text-slate-500 cursor-not-allowed'
                      : 'bg-cyan-900/20 border-cyan-700 text-cyan-400 hover:bg-cyan-900/30 hover:border-cyan-500'
                  }`}
                >
                  <Database size={14} />
                  {loadingRefresh ? '刷新中...' : '刷新物流'}
                </button>
              </div>
              <span className="text-xs text-red-900 bg-red-900/20 px-2 py-1 border border-red-900/50 font-mono">管理员权限区域</span>
            </div>
            
            {refreshStatus.message && (
              <div className={`mb-4 p-3 text-xs font-mono border ${
                refreshStatus.type === 'success' 
                  ? 'bg-green-900/20 border-green-700 text-green-400' 
                  : 'bg-red-900/20 border-red-700 text-red-400'
              }`}>
                {refreshStatus.message}
              </div>
            )}
            
            {/* 搜索和筛选功能 */}
            <div className="flex flex-col lg:flex-row gap-4 items-end lg:items-center mb-4 flex-shrink-0">
              <div className="flex-1 w-full lg:w-auto">
                  <div className="relative group">
                     <Search className="absolute left-3 top-2.5 text-slate-500 group-focus-within:text-cyan-400" size={18} />
                     <input 
                       type="text" 
                       placeholder="搜索单号、客户名称..." 
                       className="w-full pl-10 pr-4 py-2 bg-slate-900 border border-slate-700 text-slate-200 rounded-none text-sm focus:outline-none focus:border-cyan-500 font-mono transition-colors"
                       value={searchText}
                       onChange={(e) => setSearchText(e.target.value)}
                     />
                  </div>
              </div>
              
              <div className="flex flex-col space-y-1 w-full lg:w-auto">
                 <label className="text-[10px] font-bold text-cyan-500 uppercase font-mono">客户/项目筛选</label>
                 <select
                   className="bg-slate-900 border border-slate-700 text-slate-300 rounded-none px-3 py-2 text-sm focus:outline-none focus:border-cyan-500 font-mono"
                   value={customerFilter}
                   onChange={(e) => setCustomerFilter(e.target.value)}
                   onFocus={fetchCustomersWithPending}
                 >
                   <option value="all">所有客户/项目</option>
                   {uniqueCustomers.map(customer => {
                     const customerData = customersWithPending.find(c => c.customer_name === customer);
                     const pendingCount = customerData?.pending_count || 0;
                     const stats = customerStatsMap.get(customer) || { total: 0, completed: 0, latestDate: '' };
                     const isAllCompleted = stats.total > 0 && stats.total === stats.completed;
                     const latestDateStr = stats.latestDate ? new Date(stats.latestDate).toLocaleDateString('zh-CN') : '';
                     return (
                       <option
                         key={customer}
                         value={customer}
                         style={{ color: pendingCount > 0 ? 'yellow' : (isAllCompleted ? '#22c55e' : '') }}
                       >
                         {customer}{' '}
                         {stats.total > 0 && `(${stats.completed}/${stats.total})`}
                         {pendingCount > 0 && ` [待发货: ${pendingCount}]`}
                         {latestDateStr && ` [上传: ${latestDateStr}]`}
                       </option>
                     );
                   })}
                 </select>
              </div>
              
              <div className="flex flex-col space-y-1 w-full lg:w-auto">
                 <label className="text-[10px] font-bold text-cyan-500 uppercase font-mono">发货时间筛选</label>
                 <div className="flex flex-col sm:flex-row gap-2">
                     <select 
                         className="bg-slate-900 border border-slate-700 text-slate-300 rounded-none px-3 py-2 text-sm focus:outline-none focus:border-cyan-500 font-mono"
                         value={dateFilter}
                         onChange={(e) => setDateFilter(e.target.value)}
                     >
                         {dateOptions.map(option => (
                             <option key={option.value} value={option.value}>{option.label}</option>
                         ))}
                     </select>
                     {dateFilter === 'custom' && (
                         <div className="flex gap-2">
                             <input 
                                 type="date" 
                                 className="bg-slate-900 border border-slate-700 text-slate-300 rounded-none px-3 py-2 text-sm focus:outline-none focus:border-cyan-500 font-mono"
                                 value={startDate}
                                 onChange={(e) => setStartDate(e.target.value)}
                                 placeholder="开始日期"
                             />
                             <span className="flex items-center text-slate-500">至</span>
                             <input 
                                 type="date" 
                                 className="bg-slate-900 border border-slate-700 text-slate-300 rounded-none px-3 py-2 text-sm focus:outline-none focus:border-cyan-500 font-mono"
                                 value={endDate}
                                 onChange={(e) => setEndDate(e.target.value)}
                                 placeholder="结束日期"
                             />
                         </div>
                     )}
                 </div>
              </div>
            </div>
            
            {/* 批量操作栏 */}
            {selectedOrders.length > 0 && (
              <div className="mb-4 flex justify-between items-center bg-cyan-900/20 border border-cyan-500/50 p-3 flex-shrink-0">
                <div className="flex items-center space-x-4">
                  <span className="text-cyan-400 font-mono text-sm">已选择 {selectedOrders.length} 个订单</span>
                  <div className="flex items-center space-x-2 ml-4">
                    <span className="text-slate-400 text-xs">选择模式:</span>
                    <button
                      onClick={() => setDeleteMode('currentPage')}
                      className={`px-3 py-1 text-xs rounded transition ${
                        deleteMode === 'currentPage' 
                          ? 'bg-cyan-600 text-white' 
                          : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
                      }`}
                    >
                      当前页
                    </button>
                    <button
                      onClick={() => setDeleteMode('allFiltered')}
                      className={`px-3 py-1 text-xs rounded transition ${
                        deleteMode === 'allFiltered' 
                          ? 'bg-cyan-600 text-white' 
                          : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
                      }`}
                    >
                      全部订单
                    </button>
                  </div>
                </div>
                <div className="flex items-center space-x-4">
                  {batchDeleteStatus.message && (
                    <span className={`text-sm font-mono ${batchDeleteStatus.type === 'success' ? 'text-green-400' : 'text-red-400'}`}>
                      {batchDeleteStatus.message}
                    </span>
                  )}
                  <button 
                    onClick={handleBatchArchive}
                    disabled={isBatchDeleting}
                    className="bg-amber-600 text-black px-4 py-2 text-sm font-bold hover:bg-amber-500 transition flex items-center space-x-2 font-mono disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Archive size={14} />
                    <span>{isBatchDeleting ? '归档中...' : '批量归档'}</span>
                  </button>
                  <button 
                    onClick={handleBatchDelete}
                    disabled={isBatchDeleting}
                    className="bg-red-600 text-black px-4 py-2 text-sm font-bold hover:bg-red-500 transition flex items-center space-x-2 font-mono disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Trash2 size={14} />
                    <span>{isBatchDeleting ? '删除中...' : '永久删除'}</span>
                  </button>
                </div>
              </div>
            )}
            
            <div className="flex-1 overflow-y-auto border border-slate-700 bg-black/40 min-h-0">
              <table className="w-full text-left">
                <thead className="bg-slate-900 sticky top-0 text-slate-500 text-xs uppercase font-mono z-10">
                  <tr>
                    <th className="p-3 bg-slate-900 w-12">
                      <button onClick={handleSelectAll} className="text-cyan-500 hover:text-cyan-400">
                        {selectAll ? <CheckSquare size={16} /> : <Square size={16} />}
                      </button>
                    </th>
                    <th className="p-3 bg-slate-900">单号</th>
                    <th className="p-3 bg-slate-900">客户名称</th>
                    <th className="p-3 bg-slate-900">状态</th>
                    <th className="p-3 bg-slate-900">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 text-sm font-mono">
                  {filteredOrders.slice((currentPage - 1) * pageSize, currentPage * pageSize).map(o => (
                    <tr key={o.id} className={`hover:bg-slate-800 ${selectedOrders.includes(o.id) ? 'bg-cyan-900/20' : ''}`}>
                      <td className="p-3">
                        <button 
                          onClick={() => handleSelectOrder(o.id)}
                          className="text-cyan-500 hover:text-cyan-400"
                        >
                          {selectedOrders.includes(o.id) ? <CheckSquare size={16} /> : <Square size={16} />}
                        </button>
                      </td>
                      <td className="p-3 text-cyan-600">{o.order_number}</td>
                      <td className="p-3 text-slate-400">{o.details?.recipient || 'N/A'}</td>
                      <td className="p-3 text-slate-400">{ORDER_STATUS_MAP[o.status]}</td>
                      <td className="p-3">
                        <button onClick={() => deleteOrder(o.id)} className="text-red-500 hover:text-red-400 flex items-center space-x-1">
                          <Trash2 size={14} />
                          <span>删除</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            
            {/* 分页控件 */}
            {filteredOrders.length > 0 && (
              <div className="flex items-center justify-between px-4 py-3 border-t border-slate-700 bg-slate-900/50">
                <div className="text-sm text-slate-400 font-mono">
                  共 <span className="text-cyan-400">{filteredOrders.length}</span> 条记录
                </div>
                <div className="flex items-center space-x-2">
                  <button
                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                    disabled={currentPage === 1}
                    className="px-3 py-1 text-sm bg-slate-800 border border-slate-700 text-slate-300 hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed rounded"
                  >
                    上一页
                  </button>
                  <span className="text-sm text-slate-400 font-mono">
                    第 <span className="text-cyan-400">{currentPage}</span> 页
                  </span>
                  <button
                    onClick={() => setCurrentPage(p => p + 1)}
                    disabled={filteredOrders.length <= currentPage * pageSize}
                    className="px-3 py-1 text-sm bg-slate-800 border border-slate-700 text-slate-300 hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed rounded"
                  >
                    下一页
                  </button>
                </div>
              </div>
            )}
            
            <div className="mt-6 flex-shrink-0">
              <h3 className="font-bold text-slate-500 text-sm uppercase mb-2 font-mono">回收站 / 归档 ({archivedOrders.length})</h3>
              
              {/* 回收站批量操作栏 */}
              {selectedArchivedOrders.length > 0 && (
                <div className="mb-4 flex justify-between items-center bg-amber-900/20 border border-amber-500/50 p-3">
                  <span className="text-amber-400 font-mono text-sm">已选择 {selectedArchivedOrders.length} 个归档订单</span>
                  <div className="flex items-center space-x-4">
                    {batchArchiveStatus.message && (
                      <span className={`text-sm font-mono ${batchArchiveStatus.type === 'success' ? 'text-green-400' : 'text-red-400'}`}>
                        {batchArchiveStatus.message}
                      </span>
                    )}
                    <button 
                      onClick={handleBatchRestore}
                      className="bg-cyan-600 text-black px-4 py-2 text-sm font-bold hover:bg-cyan-500 transition font-mono"
                    >
                      批量还原
                    </button>
                    <button 
                      onClick={handleBatchHardDelete}
                      className="bg-red-600 text-black px-4 py-2 text-sm font-bold hover:bg-red-500 transition font-mono"
                    >
                      批量彻底删除
                    </button>
                  </div>
                </div>
              )}
              
              {archivedOrders.length > 0 && (
                <div className="bg-slate-900/50 p-4 border border-slate-800 max-h-48 overflow-y-auto">
                  {/* 全选按钮 */}
                  <div className="flex items-center space-x-2 mb-2 pb-2 border-b border-slate-800">
                    <button onClick={handleSelectAllArchived} className="text-amber-500 hover:text-amber-400">
                      {selectAllArchived ? <CheckSquare size={16} /> : <Square size={16} />}
                    </button>
                    <span className="text-xs text-amber-500 font-mono">全选</span>
                  </div>
                  
                  {archivedOrders.map(o => (
                    <div key={o.id} className={`flex justify-between items-center py-2 border-b border-slate-800 last:border-0 font-mono ${selectedArchivedOrders.includes(o.id) ? 'bg-amber-900/20' : ''}`}>
                      <div className="flex items-center space-x-3">
                        <button 
                          onClick={() => handleSelectArchivedOrder(o.id)}
                          className="text-amber-500 hover:text-amber-400"
                        >
                          {selectedArchivedOrders.includes(o.id) ? <CheckSquare size={14} /> : <Square size={14} />}
                        </button>
                        <span className="text-xs text-slate-500 line-through">{o.order_number}</span>
                      </div>
                      <div className="space-x-4">
                        <button onClick={() => restoreOrder(o.id)} className="text-xs text-cyan-600 hover:text-cyan-400">[还原]</button>
                        <button onClick={() => hardDeleteOrder(o.id)} className="text-xs text-red-900 hover:text-red-500">[彻底删除]</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Tab 2: Import */}
        {activeTab === 'import' && (
          <div className="flex flex-col items-center justify-center h-full border-2 border-dashed border-slate-700 rounded-lg bg-slate-900/30 hover:border-cyan-500/50 transition cursor-pointer group">
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleFileChange}
              accept=".xlsx,.xls,.csv"
              className="hidden"
            />
            <Upload size={48} className="text-slate-600 group-hover:text-cyan-400 transition-colors mb-6" />
            <h3 className="text-xl font-bold text-white mb-2 font-mono">拖拽文件至此</h3>
            <p className="text-slate-500 text-sm mb-8 font-mono">支持格式: .XLSX, .CSV</p>
            <div className="flex space-x-4">
              <button 
                onClick={handleImportClick}
                disabled={isProcessing}
                className={`px-8 py-3 font-bold transition shadow-[0_0_15px_rgba(6,182,212,0.5)] font-mono ${isProcessing ? 'bg-slate-600 text-slate-400 cursor-not-allowed' : 'bg-cyan-600 text-black hover:bg-cyan-500'}`}
              >
                {isProcessing ? '导入中...' : '开始上传处理'}
              </button>
              <button 
                onClick={generateImportTemplate}
                className="bg-slate-700 text-white px-8 py-3 font-bold hover:bg-slate-600 transition font-mono"
              >
                下载导入模板
              </button>
            </div>

            {importProgress && (
              <div className="w-full max-w-lg mt-8 space-y-3">
                <div className="flex justify-between items-center text-sm font-mono">
                  <span className="text-slate-400">
                    {importProgress.phase === 'uploading' && '上传文件中...'}
                    {importProgress.phase === 'initializing' && '初始化导入任务...'}
                    {importProgress.phase === 'grouping' && '按快递公司分组订单...'}
                    {importProgress.phase === 'querying_logistics' && '查询物流信息中...'}
                    {importProgress.phase === 'matching_orders' && '匹配订单与物流信息...'}
                    {importProgress.phase === 'saving_orders' && '保存订单数据中...'}
                    {importProgress.phase === 'completed' && '导入完成'}
                  </span>
                  <span className={`${importProgress.status === 'failed' ? 'text-red-400' : importProgress.status === 'success' ? 'text-green-400' : 'text-cyan-400'}`}>
                    {importProgress.progressPercent}%
                  </span>
                </div>

                <div className="w-full bg-slate-800 rounded-full h-5 overflow-hidden border border-slate-700 relative">
                  <div
                    className={`h-full transition-all duration-700 ease-out ${importProgress.status === 'failed' ? 'bg-red-500' : importProgress.status === 'success' ? 'bg-green-500' : importProgress.status === 'cancelled' ? 'bg-yellow-500' : 'bg-gradient-to-r from-cyan-500 to-blue-500'}`}
                    style={{ width: `${importProgress.progressPercent}%` }}
                  >
                    {importProgress.progressPercent > 8 && (
                      <div className="flex items-center justify-center h-full text-[11px] text-white font-bold">
                        {importProgress.progressPercent}%
                      </div>
                    )}
                  </div>
                  {(importProgress.status === 'running') && (
                    <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/10 to-transparent animate-shimmer" style={{ animation: 'shimmer 2s infinite' }} />
                  )}
                </div>

                {importProgress.status === 'running' && (
                  <div className="flex justify-center pt-3">
                    <button
                      onClick={() => setShowCancelConfirm(true)}
                      disabled={cancellingImport}
                      className="bg-red-600 text-white px-6 py-2 text-sm font-bold hover:bg-red-500 disabled:bg-red-800 disabled:cursor-not-allowed transition font-mono flex items-center space-x-2"
                    >
                      {cancellingImport ? (
                        <>
                          <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                          <span>正在取消...</span>
                        </>
                      ) : (
                        <>
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                          </svg>
                          <span>取消导入</span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-4 gap-2 text-center text-xs font-mono">
                  <div className="bg-slate-800/50 rounded p-2 border border-slate-700">
                    <div className="text-slate-500 mb-1">总订单</div>
                    <div className="text-white text-sm font-bold">{importProgress.totalOrders || '-'}</div>
                  </div>
                  <div className="bg-slate-800/50 rounded p-2 border border-slate-700">
                    <div className="text-green-500 mb-1">成功</div>
                    <div className="text-green-400 text-sm font-bold">{importProgress.successOrders}</div>
                  </div>
                  <div className="bg-slate-800/50 rounded p-2 border border-slate-700">
                    <div className="text-red-500 mb-1">失败</div>
                    <div className="text-red-400 text-sm font-bold">{importProgress.failedOrders}</div>
                  </div>
                  <div className="bg-slate-800/50 rounded p-2 border border-slate-700">
                    <div className="text-yellow-500 mb-1">跳过</div>
                    <div className="text-yellow-400 text-sm font-bold">{importProgress.skippedOrders}</div>
                  </div>
                </div>

                {importProgress.startedAt && importProgress.status === 'running' && (
                  <div className="flex justify-between text-xs text-slate-500 font-mono">
                    <span>开始时间: {new Date(importProgress.startedAt).toLocaleTimeString()}</span>
                    <span>已耗时: {importProgress.durationSeconds || Math.floor((Date.now() - new Date(importProgress.startedAt).getTime()) / 1000)}秒</span>
                  </div>
                )}

                {importProgress.status === 'success' && importProgress.completedAt && (
                  <div className="flex justify-between text-xs text-green-500 font-mono">
                    <span>完成时间: {new Date(importProgress.completedAt).toLocaleTimeString()}</span>
                    <span>总耗时: {importProgress.durationSeconds}秒</span>
                  </div>
                )}

                {importProgress.status === 'failed' && importProgress.errorMessage && (
                  <div className="bg-red-900/30 border border-red-800 rounded p-3 text-sm text-red-300 font-mono">
                    错误: {importProgress.errorMessage}
                    <div className="mt-2 text-xs text-red-400">建议：请检查文件格式是否正确，或稍后重试。</div>
                  </div>
                )}

                {(importProgress.status === 'success' || importProgress.status === 'failed' || importProgress.status === 'cancelled') && (
                  <div className="flex justify-center space-x-3 pt-2">
                    <button
                      onClick={() => {
                        setImportProgress(null);
                        setImportStatus({ message: '', type: '' });
                        localStorage.removeItem('import_task_id');
                      }}
                      className="bg-slate-700 text-white px-4 py-2 text-xs font-bold hover:bg-slate-600 transition font-mono"
                    >
                      关闭进度
                    </button>
                    {importProgress.status === 'success' && (
                      <>
                        <button
                          onClick={() => fetchAllOrders()}
                          className="bg-cyan-600 text-black px-4 py-2 text-xs font-bold hover:bg-cyan-500 transition font-mono"
                        >
                          刷新订单列表
                        </button>
                        {importProgress.failedOrders > 0 && importProgress.taskId && importProgress.taskId > 0 && (
                          <button
                            onClick={async () => {
                              try {
                                const response = await apiService.getFailedImportOrders(importProgress.taskId!);
                                if (response.success && response.data?.failedOrders) {
                                  const failedData = response.data.failedOrders;
                                  const exportData = failedData.map((item: any) => ({
                                    '行号': item.rowNumber,
                                    '错误信息': item.errorMessage,
                                    '客户/项目名称': item.originalData?.customer_name || item.originalData?.details?.customer_name || '',
                                    '收货人': item.originalData?.details?.recipient || '',
                                    '收货人电话': item.originalData?.details?.phone || item.originalData?.phone || '',
                                    '收货地址': item.originalData?.details?.destination || '',
                                    '快递公司': item.originalData?.details?.carrier || item.originalData?.carrier || '',
                                    '快递单号': item.originalData?.details?.tracking_number || item.originalData?.tracking_number || item.originalData?.order_number || '',
                                    '订单号': item.originalData?.order_number || '',
                                    '物料名称': item.originalData?.details?.product_info || '',
                                    '下单日期': item.originalData?.details?.order_date || '',
                                    '计划发货日': item.originalData?.details?.planned_ship_date || '',
                                  }));
                                  const worksheet = XLSX.utils.json_to_sheet(exportData);
                                  const workbook = XLSX.utils.book_new();
                                  XLSX.utils.book_append_sheet(workbook, worksheet, '失败订单');
                                  const timestamp = new Date().toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(/\//g, '-').replace(/,/g, '').replace(/:/g, '-');
                                  XLSX.writeFile(workbook, `failed_imports_${timestamp}.xlsx`);
                                  alert(`已导出 ${failedData.length} 条失败订单`);
                                }
                              } catch (error) {
                                console.error('导出失败订单失败:', error);
                                alert('导出失败，请重试');
                              }
                            }}
                            className="bg-red-600 text-white px-4 py-2 text-xs font-bold hover:bg-red-500 transition font-mono"
                          >
                            导出失败订单 ({importProgress.failedOrders})
                          </button>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            {!importProgress && isProcessing && (
              <div className="mt-6 flex items-center space-x-3">
                <div className="w-5 h-5 border-2 border-cyan-500 border-t-transparent rounded-full animate-spin"></div>
                <p className="text-cyan-400 font-mono text-sm animate-pulse">正在处理文件...</p>
              </div>
            )}

            {importStatus.message && !importProgress && (
              <div className={`mt-4 text-sm p-3 rounded max-w-lg whitespace-pre-wrap ${importStatus.type === 'error' ? 'bg-red-900/30 text-red-300' : importStatus.type === 'warning' ? 'bg-yellow-900/30 text-yellow-300' : 'bg-green-900/30 text-green-300'}`}>
                {importStatus.message}
              </div>
            )}
          </div>
        )}

        {/* Tab 3: System Log */}
        {activeTab === 'system' && (
          <div className="space-y-6 h-full overflow-y-auto">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold text-white font-mono">系统日志</h3>
              <div className="space-x-2">
                <button 
                  onClick={() => console.log('Store operationLogs:', useLogisticsStore.getState().operationLogs)}
                  className="bg-cyan-600 text-black px-4 py-2 text-sm font-bold hover:bg-cyan-500 transition shadow-[0_0_10px_rgba(6,182,212,0.5)] font-mono"
                >
                  查看Store日志
                </button>
                <button 
                  onClick={() => {
                    const testLog: OperationLog = {
                      id: Math.floor(Math.random() * 1000000),
                      user_id: 1,
                      username: 'test_user',
                      operation_type: OperationType.CREATE,
                      target_type: TargetType.ORDER,
                      target_id: 'test_order',
                      details: {
                        description: '测试日志，检查系统日志是否显示'
                      },
                      ip_address: '127.0.0.1',
                      created_at: new Date().toISOString()
                    };
                    useLogisticsStore.getState().addOperationLog(testLog);
                    console.log('Added test log:', testLog);
                  }}
                  className="bg-green-600 text-black px-4 py-2 text-sm font-bold hover:bg-green-500 transition shadow-[0_0_10px_rgba(16,185,129,0.5)] font-mono"
                >
                  添加测试日志
                </button>
              </div>
            </div>
            <div className="border border-slate-800 bg-black p-2 shadow-inner flex-1 flex flex-col">
              <div className="flex justify-between items-center px-2 py-1 bg-slate-900 border-b border-slate-800 mb-2 font-mono">
                <span className="text-xs text-slate-400 flex items-center"><FileText size={10} className="mr-1"/> operation_logs.log</span>
                <div className="flex space-x-1">
                  <div className="w-2 h-2 rounded-full bg-red-500"></div>
                  <div className="w-2 h-2 rounded-full bg-yellow-500"></div>
                  <div className="w-2 h-2 rounded-full bg-green-500"></div>
                </div>
              </div>
              <div 
                className="text-green-500 font-mono text-xs p-2 overflow-y-auto leading-relaxed h-full bg-black border border-slate-800"
                onScroll={(e) => {
                  const element = e.currentTarget;
                  const { scrollTop, scrollHeight, clientHeight } = element;
                  if (scrollTop + clientHeight >= scrollHeight - 100 && !loadingMoreLogs && hasMoreLogs) {
                    fetchLogs(true);
                  }
                }}
              >
                <p className="opacity-50">root@logiview:~$ tail -f /var/log/operation_logs.log</p>
                <p className="opacity-70">[DEBUG] 共找到 {operationLogs.length} 条日志</p>
                {loadingLogs && operationLogs.length === 0 ? (
                  <p>[INFO] 正在加载日志...</p>
                ) : operationLogs.length > 0 ? (
                  [...operationLogs].sort((a, b) => 
                    new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
                  ).map(log => (
                    <p key={log.id} className="mb-1">
                      <span className="text-gray-500">
                        [{new Date(log.created_at).toLocaleDateString()}] 
                        [{new Date(log.created_at).toLocaleTimeString()}]
                      </span>
                      <span className="text-blue-300 ml-2">[{log.username}]</span>
                      <span className={`ml-2 ${getOperationColor(log.operation_type)}`}>
                        [{getOperationDisplayName(log.operation_type)}]
                      </span>
                      <span className="text-purple-300 ml-2">
                        [{getTargetTypeDisplayName(log.target_type)}]
                      </span>
                      <span className="text-gray-300 ml-2">{log.details?.description || '无描述'}</span>
                    </p>
                  ))
                ) : (
                  <p>[INFO] 暂无操作日志</p>
                )}
                {loadingMoreLogs && (
                  <p className="text-yellow-400 mt-2">[INFO] 正在加载更多日志...</p>
                )}
                {!hasMoreLogs && operationLogs.length > 0 && (
                  <p className="text-green-400 mt-2">[INFO] 已加载全部日志</p>
                )}
                <p className="animate-pulse">_</p>
              </div>
            </div>
          </div>
        )}

        {/* Tab 4: Users */}
        {activeTab === 'users' && (
          <div className="h-full space-y-6 overflow-y-auto">
            <div className="flex justify-between items-center">
              <h3 className="text-lg font-bold text-white font-mono">用户管理</h3>
              <button 
                onClick={() => setShowCreateUserForm(true)}
                className="bg-green-600 text-black px-4 py-2 font-bold hover:bg-green-500 transition shadow-[0_0_10px_rgba(16,185,129,0.5)] font-mono flex items-center"
              >
                <UserPlus size={16} className="mr-2" />
                创建用户
              </button>
            </div>
            
            <div className="border border-slate-700 bg-black/40 overflow-hidden">
              <table className="w-full text-left">
                <thead className="bg-slate-900 sticky top-0 text-slate-500 text-xs uppercase font-mono">
                  <tr>
                    <th className="p-3">用户名</th>
                    <th className="p-3">邮箱</th>
                    <th className="p-3">角色</th>
                    <th className="p-3">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 text-sm font-mono">
                  {users.map(user => (
                    <tr key={user.id} className="hover:bg-slate-800">
                      <td className="p-3 text-cyan-600">{user.username}</td>
                      <td className="p-3 text-slate-400">{user.email}</td>
                      <td className="p-3 text-slate-400">{user.role === Role.ADMIN ? '管理员' : '普通用户'}</td>
                      <td className="p-3">
                        <button 
                          className="text-red-500 hover:text-red-400 flex items-center space-x-1"
                          onClick={() => {
                            if (window.confirm('确定要删除此用户吗？')) {
                              deleteUser(user.id).then(result => {
                                if (result.success) {
                                  alert('删除成功');
                                } else {
                                  alert('删除失败');
                                }
                              });
                            }
                          }}
                        >
                          <Trash2 size={14} />
                          <span>删除</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            
            {showCreateUserForm && (
              <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50">
                <div className="bg-slate-900 border border-cyan-500 p-6 max-w-md w-full">
                  <div className="flex justify-between items-center mb-4">
                    <h3 className="text-lg font-bold text-white font-mono">创建新用户</h3>
                    <button onClick={() => setShowCreateUserForm(false)} className="text-slate-500 hover:text-white">
                      <X size={20} />
                    </button>
                  </div>
                  <form onSubmit={handleCreateUser} className="space-y-4 font-mono">
                    <div>
                      <label className="block text-xs text-cyan-600 mb-1 uppercase">用户名</label>
                      <input 
                        type="text" 
                        value={newUser.username}
                        onChange={e => setNewUser({...newUser, username: e.target.value})}
                        className="w-full bg-black border border-slate-700 text-white p-3 focus:border-cyan-500 focus:outline-none"
                        placeholder="admin"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-cyan-600 mb-1 uppercase">邮箱</label>
                      <input 
                        type="email" 
                        value={newUser.email}
                        onChange={e => setNewUser({...newUser, email: e.target.value})}
                        className="w-full bg-black border border-slate-700 text-white p-3 focus:border-cyan-500 focus:outline-none"
                        placeholder="admin@example.com"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-cyan-600 mb-1 uppercase">密码</label>
                      <input 
                        type="password" 
                        value={newUser.password}
                        onChange={e => setNewUser({...newUser, password: e.target.value})}
                        className="w-full bg-black border border-slate-700 text-white p-3 focus:border-cyan-500 focus:outline-none"
                        placeholder="********"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-cyan-600 mb-1 uppercase">角色</label>
                      <select 
                        value={newUser.role}
                        onChange={e => setNewUser({...newUser, role: e.target.value as Role})}
                        className="w-full bg-black border border-slate-700 text-white p-3 focus:border-cyan-500 focus:outline-none"
                      >
                        <option value={Role.USER}>普通用户</option>
                        <option value={Role.ADMIN}>管理员</option>
                      </select>
                    </div>
                    {userFormError && (
                      <div className="bg-red-900/30 text-red-400 p-2 text-xs">
                        {userFormError}
                      </div>
                    )}
                    {userFormSuccess && (
                      <div className="bg-green-900/30 text-green-400 p-2 text-xs">
                        {userFormSuccess}
                      </div>
                    )}
                    <div className="flex space-x-4">
                      <button 
                        type="submit" 
                        className="flex-1 bg-cyan-600 text-black py-2 font-bold hover:bg-cyan-500 transition font-mono"
                        disabled={loadingCreateUser}
                      >
                        {loadingCreateUser ? '创建中...' : '创建用户'}
                      </button>
                      <button 
                        type="button" 
                        onClick={() => setShowCreateUserForm(false)}
                        className="flex-1 bg-slate-700 text-white py-2 font-bold hover:bg-slate-600 transition font-mono"
                      >
                        取消
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tab 5: Configuration */}
        {activeTab === 'config' && (
          <div className="max-w-2xl mx-auto h-full space-y-8 font-mono">
            <div className="p-4 bg-amber-900/20 border border-amber-600/50 flex items-start space-x-3">
              <ShieldAlert className="text-amber-500 flex-shrink-0" size={24} />
              <div>
                <h4 className="text-amber-500 font-bold text-sm mb-1">运行环境说明</h4>
                <p className="text-amber-200/70 text-xs leading-relaxed">
                  当前系统处于 <span className="text-white font-bold">本地模拟模式 (Local Mock)</span>。
                  所有数据仅存储在浏览器内存中，刷新页面后数据将重置。
                  如需部署到生产环境，请配置下方真实的 API 服务器地址。
                </p>
              </div>
            </div>

            <div className="space-y-6">
              <div className="border-b border-slate-700 pb-2">
                <h3 className="text-white font-bold flex items-center">
                  <Settings size={18} className="mr-2 text-cyan-400" />
                  系统配置
                </h3>
              </div>
              
              <div className="space-y-4">
                <div>
                  <label className="block text-xs text-cyan-600 mb-1 uppercase">API 端点</label>
                  <input 
                    type="text" 
                    value={config.apiEndpoint}
                    onChange={e => setConfig({...config, apiEndpoint: e.target.value})}
                    className="w-full bg-black border border-slate-700 text-white p-3 focus:border-cyan-500 focus:outline-none font-mono"
                  />
                </div>
                
                <div>
                  <label className="block text-xs text-cyan-600 mb-1 uppercase">WebSocket 端点</label>
                  <input 
                    type="text" 
                    value={config.wsEndpoint}
                    onChange={e => setConfig({...config, wsEndpoint: e.target.value})}
                    className="w-full bg-black border border-slate-700 text-white p-3 focus:border-cyan-500 focus:outline-none font-mono"
                  />
                </div>
                
                <div>
                  <label className="block text-xs text-cyan-600 mb-1 uppercase">数据源</label>
                  <select 
                    value={config.dataSource}
                    onChange={e => setConfig({...config, dataSource: e.target.value})}
                    className="w-full bg-black border border-slate-700 text-white p-3 focus:border-cyan-500 focus:outline-none font-mono"
                  >
                    <option value="local_mock">本地模拟</option>
                    <option value="api">API 服务器</option>
                  </select>
                </div>
                
                <div>
                  <label className="block text-xs text-cyan-600 mb-1 uppercase">API Key</label>
                  <input 
                    type="text" 
                    value={config.apiKey}
                    onChange={e => setConfig({...config, apiKey: e.target.value})}
                    className="w-full bg-black border border-slate-700 text-white p-3 focus:border-cyan-500 focus:outline-none font-mono"
                  />
                </div>
                
                <div className="flex items-center space-x-2">
                  <input 
                    type="checkbox" 
                    checked={config.autoSync}
                    onChange={e => setConfig({...config, autoSync: e.target.checked})}
                    className="rounded border-slate-700 bg-black text-cyan-500 focus:ring-cyan-500"
                  />
                  <label className="text-sm text-slate-400 font-mono">自动同步数据</label>
                </div>
              </div>
              
              <div className="flex space-x-4">
                <button
                  className="flex-1 bg-cyan-600 text-black py-3 font-bold hover:bg-cyan-500 transition shadow-[0_0_15px_rgba(6,182,212,0.5)] font-mono"
                >
                  保存配置
                </button>
                <button
                  className="flex-1 bg-slate-700 text-white py-3 font-bold hover:bg-slate-600 transition font-mono"
                >
                  恢复默认
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Tab 6: 导出失败记录 */}
        {activeTab === 'failedExports' && (
          <FailedExportsTab />
        )}
      </div>
    </div>
  );
};

const FailedExportsTab: React.FC = () => {
  const [records, setRecords] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [loading, setLoading] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [selectedRecords, setSelectedRecords] = useState<number[]>([]);
  const [selectAll, setSelectAll] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteType, setDeleteType] = useState<'soft' | 'permanent'>('soft');
  const [statistics, setStatistics] = useState<{ total: number; pending: number; exported: number; failed: number; deleted: number } | null>(null);

  const fetchRecords = useCallback(async () => {
    setLoading(true);
    try {
      const response = await apiService.getFailedExportRecords({
        page: currentPage,
        pageSize,
        searchText: searchText || undefined,
        status: statusFilter !== 'all' ? statusFilter : undefined,
      });
      if (response.success && response.data) {
        setRecords(response.data.records || []);
        setTotal(response.data.total || 0);
      }
    } catch (error) {
      console.error('获取导出失败记录失败:', error);
    } finally {
      setLoading(false);
    }
  }, [currentPage, pageSize, searchText, statusFilter]);

  const fetchStatistics = useCallback(async () => {
    try {
      const response = await apiService.getFailedExportStatistics();
      if (response.success && response.data) {
        setStatistics(response.data);
      }
    } catch (error) {
      console.error('获取统计数据失败:', error);
    }
  }, []);

  useEffect(() => {
    fetchRecords();
  }, [fetchRecords]);

  useEffect(() => {
    fetchStatistics();
  }, [fetchStatistics]);

  const handleSelectAll = (checked: boolean) => {
    setSelectAll(checked);
    if (checked) {
      setSelectedRecords(records.map(r => r.id));
    } else {
      setSelectedRecords([]);
    }
  };

  const handleSelectRecord = (id: number, checked: boolean) => {
    if (checked) {
      setSelectedRecords([...selectedRecords, id]);
    } else {
      setSelectedRecords(selectedRecords.filter(i => i !== id));
    }
  };

  const handleDelete = async (type: 'soft' | 'permanent') => {
    if (selectedRecords.length === 0) return;

    setDeleteType(type);
    setShowDeleteConfirm(true);
  };

  const confirmDelete = async () => {
    try {
      let response;
      if (deleteType === 'permanent') {
        response = await apiService.batchPermanentDeleteFailedExportRecords(selectedRecords);
      } else {
        response = await apiService.batchDeleteFailedExportRecords(selectedRecords);
      }

      if (response.success) {
        setSelectedRecords([]);
        setSelectAll(false);
        fetchRecords();
        fetchStatistics();
      }
    } catch (error) {
      console.error('删除失败:', error);
    } finally {
      setShowDeleteConfirm(false);
    }
  };

  const handleExportSelected = () => {
    if (selectedRecords.length === 0) return;

    const selectedData = records.filter(r => selectedRecords.includes(r.id));
    const exportData = selectedData.map(r => ({
      '订单号': r.order_number,
      '客户名称': r.customer_name,
      '任务名称': r.task_name,
      '失败原因': r.error_reason,
      '导出时间': r.exported_at ? new Date(r.exported_at).toLocaleString() : '-',
      '导出人': r.exported_by || '-',
      '状态': r.status,
    }));

    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '导出失败记录');
    XLSX.writeFile(wb, `导出失败记录_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const totalPages = Math.ceil(total / pageSize);

  const getStatusBadge = (status: string) => {
    const statusMap: Record<string, { bg: string; text: string; label: string }> = {
      pending: { bg: 'bg-yellow-900/30', text: 'text-yellow-400', label: '待处理' },
      exported: { bg: 'bg-green-900/30', text: 'text-green-400', label: '已导出' },
      failed: { bg: 'bg-red-900/30', text: 'text-red-400', label: '失败' },
      deleted: { bg: 'bg-slate-900/30', text: 'text-slate-400', label: '已删除' },
    };
    const style = statusMap[status] || statusMap.pending;
    return (
      <span className={`px-2 py-1 text-xs font-mono border ${style.bg} ${style.text} border-current rounded`}>
        {style.label}
      </span>
    );
  };

  return (
    <div className="h-full flex flex-col">
      <div className="mb-4 flex justify-between items-center flex-shrink-0">
        <div className="flex items-center gap-4">
          <h3 className="font-bold text-slate-300 font-mono">导出失败记录 ({total})</h3>
          {statistics && (
            <div className="flex gap-3 text-xs font-mono">
              <span className="text-yellow-400">待处理: {statistics.pending}</span>
              <span className="text-green-400">已导出: {statistics.exported}</span>
              <span className="text-red-400">失败: {statistics.failed}</span>
            </div>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleExportSelected}
            disabled={selectedRecords.length === 0}
            className={`flex items-center gap-2 px-3 py-1.5 text-xs font-bold font-mono border transition-all ${
              selectedRecords.length === 0
                ? 'bg-slate-800 border-slate-700 text-slate-500 cursor-not-allowed'
                : 'bg-green-900/20 border-green-700 text-green-400 hover:bg-green-900/30 hover:border-green-500'
            }`}
          >
            <Download size={14} />
            导出选中 ({selectedRecords.length})
          </button>
          <button
            onClick={() => handleDelete('soft')}
            disabled={selectedRecords.length === 0}
            className={`flex items-center gap-2 px-3 py-1.5 text-xs font-bold font-mono border transition-all ${
              selectedRecords.length === 0
                ? 'bg-slate-800 border-slate-700 text-slate-500 cursor-not-allowed'
                : 'bg-orange-900/20 border-orange-700 text-orange-400 hover:bg-orange-900/30 hover:border-orange-500'
            }`}
          >
            <Archive size={14} />
            批量删除 ({selectedRecords.length})
          </button>
          <button
            onClick={() => handleDelete('permanent')}
            disabled={selectedRecords.length === 0}
            className={`flex items-center gap-2 px-3 py-1.5 text-xs font-bold font-mono border transition-all ${
              selectedRecords.length === 0
                ? 'bg-slate-800 border-slate-700 text-slate-500 cursor-not-allowed'
                : 'bg-red-900/20 border-red-700 text-red-400 hover:bg-red-900/30 hover:border-red-500'
            }`}
          >
            <Trash2 size={14} />
            永久删除 ({selectedRecords.length})
          </button>
        </div>
      </div>

      <div className="flex flex-col lg:flex-row gap-4 items-end lg:items-center mb-4 flex-shrink-0">
        <div className="flex-1 w-full lg:w-auto">
          <div className="relative group">
            <Search className="absolute left-3 top-2.5 text-slate-500 group-focus-within:text-cyan-400" size={18} />
            <input
              type="text"
              placeholder="搜索订单号、客户名称、失败原因..."
              className="w-full pl-10 pr-4 py-2 bg-slate-900 border border-slate-700 text-slate-200 rounded-none text-sm focus:outline-none focus:border-cyan-500 font-mono transition-colors"
              value={searchText}
              onChange={(e) => { setSearchText(e.target.value); setCurrentPage(1); }}
            />
          </div>
        </div>

        <div className="flex flex-col space-y-1 w-full lg:w-auto">
          <label className="text-[10px] font-bold text-cyan-500 uppercase font-mono">状态筛选</label>
          <select
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setCurrentPage(1); }}
            className="bg-slate-900 border border-slate-700 text-slate-200 px-3 py-2 text-sm focus:outline-none focus:border-cyan-500 font-mono"
          >
            <option value="all">全部状态</option>
            <option value="pending">待处理</option>
            <option value="exported">已导出</option>
            <option value="failed">失败</option>
            <option value="deleted">已删除</option>
          </select>
        </div>

        <div className="flex flex-col space-y-1 w-full lg:w-auto">
          <label className="text-[10px] font-bold text-cyan-500 uppercase font-mono">每页数量</label>
          <select
            value={pageSize}
            onChange={(e) => { setPageSize(Number(e.target.value)); setCurrentPage(1); }}
            className="bg-slate-900 border border-slate-700 text-slate-200 px-3 py-2 text-sm focus:outline-none focus:border-cyan-500 font-mono"
          >
            <option value={10}>10条/页</option>
            <option value={20}>20条/页</option>
            <option value={50}>50条/页</option>
            <option value={100}>100条/页</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="flex-1 flex items-center justify-center">
          <div className="text-cyan-400 font-mono">加载中...</div>
        </div>
      ) : records.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-slate-500">
          <FileX size={48} className="mb-4" />
          <p className="font-mono">暂无导出失败记录</p>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto min-h-0">
          <table className="w-full text-sm font-mono">
            <thead className="sticky top-0 bg-slate-800 text-slate-400">
              <tr>
                <th className="p-2 text-left w-8">
                  <input
                    type="checkbox"
                    checked={selectAll}
                    onChange={(e) => handleSelectAll(e.target.checked)}
                    className="rounded border-slate-600 bg-slate-900 text-cyan-500 focus:ring-cyan-500"
                  />
                </th>
                <th className="p-2 text-left">ID</th>
                <th className="p-2 text-left">订单号</th>
                <th className="p-2 text-left">客户名称</th>
                <th className="p-2 text-left">任务名称</th>
                <th className="p-2 text-left">失败原因</th>
                <th className="p-2 text-left">状态</th>
                <th className="p-2 text-left">导出时间</th>
                <th className="p-2 text-left">导出人</th>
              </tr>
            </thead>
            <tbody className="text-slate-300">
              {records.map((record) => (
                <tr key={record.id} className="border-t border-slate-800 hover:bg-slate-900/50">
                  <td className="p-2">
                    <input
                      type="checkbox"
                      checked={selectedRecords.includes(record.id)}
                      onChange={(e) => handleSelectRecord(record.id, e.target.checked)}
                      className="rounded border-slate-600 bg-slate-900 text-cyan-500 focus:ring-cyan-500"
                    />
                  </td>
                  <td className="p-2 text-cyan-400">{record.id}</td>
                  <td className="p-2">{record.order_number || '-'}</td>
                  <td className="p-2">{record.customer_name || '-'}</td>
                  <td className="p-2">{record.task_name || '-'}</td>
                  <td className="p-2 max-w-xs truncate" title={record.error_reason}>
                    <div className="flex items-center gap-1">
                      <AlertCircle size={14} className="text-red-400 flex-shrink-0" />
                      <span className="truncate">{record.error_reason || '-'}</span>
                    </div>
                  </td>
                  <td className="p-2">{getStatusBadge(record.status)}</td>
                  <td className="p-2 text-slate-500">{record.exported_at ? new Date(record.exported_at).toLocaleString() : '-'}</td>
                  <td className="p-2 text-slate-500">{record.exported_by || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between mt-4 pt-4 border-t border-slate-800 flex-shrink-0">
          <div className="text-sm text-slate-500 font-mono">
            显示 {(currentPage - 1) * pageSize + 1} - {Math.min(currentPage * pageSize, total)} 条，共 {total} 条
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              disabled={currentPage === 1}
              className="p-2 bg-slate-800 border border-slate-700 text-slate-300 hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <ChevronLeft size={16} />
            </button>
            <span className="px-3 py-1 bg-slate-800 border border-slate-700 text-slate-300 font-mono text-sm">
              {currentPage} / {totalPages}
            </span>
            <button
              onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
              disabled={currentPage === totalPages}
              className="p-2 bg-slate-800 border border-slate-700 text-slate-300 hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      )}

      {showDeleteConfirm && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center z-50">
          <div className="bg-slate-900 border border-slate-700 p-6 max-w-md w-full mx-4">
            <div className="flex items-center space-x-3 mb-4">
              <div className={`w-10 h-10 ${deleteType === 'permanent' ? 'bg-red-600' : 'bg-orange-600'} rounded-full flex items-center justify-center`}>
                <Trash2 className="w-6 h-6 text-white" />
              </div>
              <h3 className="text-xl font-bold text-white">
                确认{deleteType === 'permanent' ? '永久' : ''}删除
              </h3>
            </div>
            <p className="text-slate-300 mb-4">
              确定要{deleteType === 'permanent' ? '永久' : ''}删除选中的 {selectedRecords.length} 条记录吗？
              {deleteType === 'permanent' && (
                <span className="text-red-400 block mt-2">⚠️ 警告：此操作将永久删除数据，无法恢复！</span>
              )}
            </p>
            <div className="flex justify-end space-x-3">
              <button
                onClick={() => setShowDeleteConfirm(false)}
                className="px-4 py-2 bg-slate-700 text-white hover:bg-slate-600 font-mono"
              >
                取消
              </button>
              <button
                onClick={confirmDelete}
                className={`px-4 py-2 ${deleteType === 'permanent' ? 'bg-red-600 hover:bg-red-500' : 'bg-orange-600 hover:bg-orange-500'} text-white font-mono`}
              >
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
