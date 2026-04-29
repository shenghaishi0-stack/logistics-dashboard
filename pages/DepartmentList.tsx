import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useLogisticsStore } from '../services/store';
import { OrderStatus, DEPARTMENTS, Order, WarningStatus, ORDER_STATUS_MAP, WARNING_STATUS_MAP } from '../types';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, Download, ChevronRight, AlertCircle, Filter, Activity, CheckCircle, Circle, MessageCircle, Copy, Check, X } from 'lucide-react';
import { apiService } from '../services/api';
import * as XLSX from 'xlsx';

export const DepartmentList: React.FC = () => {
  const { orders, fetchAllOrders, pagination } = useLogisticsStore();
  const [searchParams] = useSearchParams();
  const filterParam = searchParams.get('filter');

  let initialFilter = 'all';
  let initialStatus = 'all';

  if (filterParam === 'risk') {
    initialFilter = 'risk';
    initialStatus = OrderStatus.PENDING;
  } else if (filterParam === 'pending') {
    initialFilter = 'pending';
    initialStatus = OrderStatus.PENDING;
  } else if (filterParam === 'in_transit') {
    initialFilter = 'in_transit';
    initialStatus = OrderStatus.IN_TRANSIT;
  } else if (filterParam === 'delivered') {
    initialFilter = 'delivered';
    initialStatus = OrderStatus.DELIVERED;
  } else if (filterParam === 'agent_pickup') {
    initialFilter = 'agent_pickup';
    initialStatus = OrderStatus.AGENT_PICKUP;
  } else if (filterParam === 'returned') {
    initialFilter = 'returned';
    initialStatus = OrderStatus.RETURNED;
  } else if (filterParam === 'exception') {
    initialFilter = 'exception';
    initialStatus = OrderStatus.EXCEPTION;
  }

  const [customerFilter, setCustomerFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<string>(initialStatus);
  const [searchText, setSearchText] = useState('');
  const [isRiskMode, setIsRiskMode] = useState(initialFilter === 'risk');
  const [isPendingMode, setIsPendingMode] = useState(initialFilter === 'pending');
  const [isStatusMode, setIsStatusMode] = useState(
    initialFilter === 'in_transit' ||
    initialFilter === 'delivered' ||
    initialFilter === 'agent_pickup' ||
    initialFilter === 'returned' ||
    initialFilter === 'exception'
  );
  const [destinationFilter, setDestinationFilter] = useState('all');
  const [carrierFilter, setCarrierFilter] = useState('all');
  const [warningFilter, setWarningFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [processingFilter, setProcessingFilter] = useState('all');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [remarkModal, setRemarkModal] = useState<{ visible: boolean; order: Order | null }>({ visible: false, order: null });
  const [remarkText, setRemarkText] = useState('');
  const [isSavingRemark, setIsSavingRemark] = useState(false);
  const [remarkSaveSuccess, setRemarkSaveSuccess] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize] = useState(50);
  const modalRef = useRef<HTMLDivElement>(null);

  const buildFilterParams = useCallback(() => {
    const filters: any = {};

    if (customerFilter !== 'all') {
      filters.customer_name = customerFilter;
    }
    if (destinationFilter !== 'all') {
      filters.destination = destinationFilter;
    }
    if (carrierFilter !== 'all') {
      filters.carrier = carrierFilter;
    }
    if (processingFilter !== 'all') {
      filters.processing_status = processingFilter;
    }

    if (isPendingMode) {
      filters.status = OrderStatus.PENDING;
      console.log('buildFilterParams: isPendingMode=true, setting status to:', OrderStatus.PENDING);
    } else if (isRiskMode) {
      filters.risk_mode = true;
      console.log('buildFilterParams: isRiskMode=true, setting risk_mode to true');
    } else if (statusFilter !== 'all') {
      filters.status = statusFilter;
      console.log('buildFilterParams: statusFilter=', statusFilter, '-> setting filters.status=', filters.status);
    } else {
      console.log('buildFilterParams: no status filter applied (statusFilter=all)');
    }

    if (warningFilter !== 'all' && !isRiskMode) {
      filters.warning_status = warningFilter;
    }

    if (dateFilter !== 'all') {
      filters.date_filter = dateFilter;
      if (dateFilter === 'custom') {
        if (startDate) filters.start_date = startDate;
        if (endDate) filters.end_date = endDate;
      }
    }

    if (searchText) {
      filters.search = searchText;
    }

    return filters;
  }, [customerFilter, destinationFilter, carrierFilter, processingFilter, isPendingMode, isRiskMode, statusFilter, warningFilter, dateFilter, startDate, endDate, searchText]);

  const loadOrders = useCallback((page: number = 1) => {
    const filters = buildFilterParams();
    console.log('loadOrders called:', { page, filters, statusFilter, isPendingMode, isRiskMode, isStatusMode });
    console.log('API request filters:', filters);
console.log('API request actual:', `/orders?page=${page}&limit=50&is_archived=false${filters.status ? '&status=' + filters.status : ''}`);
    fetchAllOrders(page, 50, filters);
    setCurrentPage(page);
  }, [fetchAllOrders, buildFilterParams]);

  useEffect(() => {
    loadOrders(1);
  }, [loadOrders]);

  const handleFilterChange = (newFilter?: typeof statusFilter) => {
    loadOrders(1);
  };

  const handlePageChange = (page: number) => {
    loadOrders(page);
  };

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1500);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1500);
    }
  };

  const openRemarkModal = (e: React.MouseEvent, order: Order) => {
    e.stopPropagation();
    setRemarkModal({ visible: true, order });
    setRemarkText('');
    setRemarkSaveSuccess(false);
  };

  const closeRemarkModal = () => {
    setRemarkModal({ visible: false, order: null });
    setRemarkText('');
    setRemarkSaveSuccess(false);
  };

  const handleSaveRemark = async () => {
    if (!remarkText.trim() || !remarkModal.order) return;
    setIsSavingRemark(true);
    setRemarkSaveSuccess(false);
    try {
      const state = useLogisticsStore.getState();
      const operator = state.auth.user?.username || '当前用户';
      const response = await apiService.post(`/orders/${remarkModal.order.id}/remarks`, {
        content: remarkText.trim(),
        operator
      });
      if (response.success) {
        setRemarkSaveSuccess(true);
        await fetchAllOrders(currentPage, 50, buildFilterParams());
        setTimeout(() => closeRemarkModal(), 800);
      }
    } catch (error) {
      console.error('添加备注失败:', error);
    } finally {
      setIsSavingRemark(false);
    }
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (modalRef.current && !modalRef.current.contains(e.target as Node)) {
        closeRemarkModal();
      }
    };
    if (remarkModal.visible) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [remarkModal.visible]);

  // 日期范围选项
  const dateOptions = [
    { value: 'all', label: '所有日期' },
    { value: 'today', label: '今天' },
    { value: 'week', label: '近7天' },
    { value: 'month', label: '近30天' },
    { value: 'custom', label: '自定义' }
  ];

  // 获取唯一的目的地、承运商和客户列表
  const uniqueDestinations = [...new Set(orders.filter(o => !o.is_archived).map(o => o.details?.destination).filter(Boolean))].sort();
  const uniqueCarriers = [...new Set(orders.filter(o => !o.is_archived).map(o => o.details?.carrier).filter(Boolean))].sort();
  const uniqueCustomers = [...new Set(orders.filter(o => !o.is_archived).map(o => o.customer_name).filter(Boolean))].sort();

  const isRisk = (order: Order) => {
    return order.warning_status !== WarningStatus.NONE;
  };

  const handleExport = async () => {
    if (isExporting) return;

    setIsExporting(true);
    setExportMessage('正在准备导出...');

    try {
      const filters = buildFilterParams();
      const queryParams: Record<string, any> = {
        is_archived: false,
        ...filters,
      };

      setExportMessage('正在从服务器获取订单数据...');
      const response = await apiService.get<{ orders: Order[] }>('/orders/export', queryParams, { useCache: false });

      if (!response.success || !response.data || !response.data.orders) {
        throw new Error(response.message || '导出接口调用失败');
      }

      const allOrders = response.data.orders;
      setExportMessage(`正在处理 ${allOrders.length} 条订单数据...`);

      const sortedOrders = [...allOrders].sort((a, b) => a.id - b.id);

      const exportData = sortedOrders.map(o => ({
        '客户/项目名称': o.customer_name,
        '申请单号/外部订单号': o.details?.application_number || '',
        '收货地址': o.details?.destination || '',
        '收货人': o.details?.recipient || '',
        '收货人电话': o.details?.phone || '',
        '物料名称': o.details?.product_info || '',
        '订单号': o.details?.internal_order_number || o.order_number,
        '快递公司': o.details?.carrier || '',
        '快递单号': o.order_number,
        '下单日期': o.details?.order_date ? new Date(o.details.order_date).toLocaleDateString() : '',
        '计划发货日': o.details?.planned_ship_date ? new Date(o.details.planned_ship_date).toLocaleDateString() : '',
        '备注': o.remarks && o.remarks.length > 0 ? o.remarks[o.remarks.length - 1].content || '' : (o.details?.note || ''),
        '物流状态': ORDER_STATUS_MAP[o.status] || o.status,
        '处理状态': o.processing_status === 'processed' ? '已处理' : '未处理',
        '备注信息': o.remarks && o.remarks.length > 0 ?
          o.remarks.map((remark: any) => {
            const time = new Date(remark.createdAt).toLocaleString();
            return `${time} - ${remark.operator}: ${remark.content}`;
          }).join('\n') : '暂无备注信息',
        '物流信息': o.details?.timeline && Array.isArray(o.details.timeline) && o.details.timeline.length > 0 ?
          o.details.timeline.map((entry: any) => {
            const time = entry.time ? new Date(entry.time).toLocaleString() : '';
            const status = entry.status || '';
            const description = entry.description || '';
            return `${time} - ${status}: ${description}`;
          }).join('\n') : '暂无物流信息'
      }));

      setExportMessage('正在生成Excel文件...');
      const worksheet = XLSX.utils.json_to_sheet(exportData);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, '订单数据');

      const timestamp = new Date().toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(/\//g, '-').replace(/,/g, '').replace(/:/g, '-');
      XLSX.writeFile(workbook, `logistics_export_${timestamp}.xlsx`);

      setExportMessage('');
      setIsExporting(false);
      alert(`导出成功！共 ${allOrders.length} 条订单已保存`);
    } catch (error) {
      console.error('导出失败:', error);
      setExportMessage('');
      setIsExporting(false);
      alert(`导出失败: ${(error as Error).message || '请重试'}`);
    }
  };

  // Helper for progress bar visual
  const getProgress = (status: OrderStatus) => {
    switch (status) {
        case OrderStatus.PENDING: return { width: '25%', color: 'bg-amber-500' };
        case OrderStatus.IN_TRANSIT: return { width: '65%', color: 'bg-blue-500' };
        case OrderStatus.DELIVERED: return { width: '100%', color: 'bg-green-500' };
        case OrderStatus.AGENT_PICKUP: return { width: '95%', color: 'bg-purple-500' };
        case OrderStatus.RETURNED: return { width: '100%', color: 'bg-red-500' };
        default: return { width: '0%', color: 'bg-slate-500' };
    }
  };

  return (
    <div className="p-6 h-full flex flex-col">
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 gap-4 z-10">
        <div>
           <div className="flex items-center gap-3">
              <h2 className="text-2xl font-bold text-white tracking-wide font-mono">DETAILS // 业务明细</h2>
              {isPendingMode && (
                  <span className="px-3 py-1 bg-amber-600/20 border border-amber-600 text-amber-400 text-xs font-mono font-bold rounded-sm">
                      待发货模式
                  </span>
              )}
              {isStatusMode && (
                  <span className="px-3 py-1 bg-cyan-600/20 border border-cyan-600 text-cyan-400 text-xs font-mono font-bold rounded-sm">
                      {ORDER_STATUS_MAP[statusFilter as OrderStatus]}模式
                  </span>
              )}
              {isRiskMode && (
                  <span className="px-3 py-1 bg-red-600/20 border border-red-600 text-red-400 text-xs font-mono font-bold rounded-sm">
                      风险模式
                  </span>
              )}
           </div>
           <p className="text-cyan-500/60 text-xs font-mono mt-1">LOGISTICS_DATA_TABLE_V1</p>
        </div>
        <div className="flex gap-2 items-center">
           {isExporting && exportMessage && (
             <span className="text-cyan-400 text-xs font-mono animate-pulse">{exportMessage}</span>
           )}
           <button
             onClick={handleExport}
             disabled={isExporting}
             className="flex items-center space-x-2 bg-gradient-to-r from-cyan-600 to-blue-600 border border-cyan-500 text-white px-4 py-2 hover:from-cyan-500 hover:to-blue-500 transition font-mono text-sm disabled:opacity-50 shadow-lg shadow-cyan-500/20"
           >
             {isExporting ? (
               <span className="animate-spin">⟳</span>
             ) : (
               <Download size={14} />
             )}
             <span>{isExporting ? '导出中...' : '批量导出'}</span>
           </button>
        </div>
      </div>

      {/* Filters */}
      <div className="tech-card tech-border p-4 mb-6 flex flex-wrap gap-4 items-center z-10">
         <div className="flex flex-col space-y-1 w-full lg:w-auto min-w-[150px] max-w-[200px]">
            <label className="text-[10px] font-bold text-cyan-500 uppercase font-mono">客户/项目筛选</label>
            <select
              className="bg-slate-900 border border-slate-700 text-slate-300 rounded-none px-3 py-2 text-sm focus:outline-none focus:border-cyan-500 font-mono max-w-[200px]"
              value={customerFilter}
              onChange={(e) => { setCustomerFilter(e.target.value); handleFilterChange(); }}
            >
              <option value="all">所有客户/项目</option>
              {uniqueCustomers.map(customer => <option key={customer} value={customer}>{customer}</option>)}
            </select>
         </div>

         <div className="flex-1 min-w-[200px] max-w-[400px]">
             <div className="relative group w-full">
                <Search className="absolute left-3 top-2.5 text-slate-500 group-focus-within:text-cyan-400" size={18} />
                <input
                  type="text"
                  placeholder="搜索单号、客户名称或目的地..."
                  className="w-full pl-10 pr-4 py-2 bg-slate-900 border border-slate-700 text-slate-200 rounded-none text-sm focus:outline-none focus:border-cyan-500 font-mono transition-colors"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleFilterChange()}
                />
             </div>
         </div>

         <div className="flex flex-col space-y-1 w-full lg:w-auto min-w-[150px] max-w-[250px]">
            <label className="text-[10px] font-bold text-cyan-500 uppercase font-mono">状态筛选</label>
            <div className="flex items-center space-x-2">
                 <select
                    className="bg-slate-900 border border-slate-700 text-slate-300 rounded-none px-3 py-2 text-sm focus:outline-none focus:border-cyan-500 disabled:opacity-50 font-mono max-w-[150px]"
                    value={statusFilter}
                    onChange={(e) => { setStatusFilter(e.target.value); handleFilterChange(); }}
                    disabled={isRiskMode || isPendingMode}
                    >
                    <option value="all">所有状态</option>
                    {Object.values(OrderStatus).map(s => <option key={s} value={s}>{ORDER_STATUS_MAP[s]}</option>)}
                </select>
                <div className="flex items-center">
                    <input
                        type="checkbox"
                        id="riskCheck"
                        className="w-4 h-4 bg-slate-900 border-red-900 checked:bg-red-600 focus:ring-red-500 rounded-none"
                        checked={isRiskMode}
                        onChange={(e) => {
                            setIsRiskMode(e.target.checked);
                            setIsPendingMode(false);
                            setIsStatusMode(false);
                            handleFilterChange();
                        }}
                        disabled={isPendingMode}
                    />
                    <label htmlFor="riskCheck" className={`ml-2 text-xs font-mono flex items-center ${isRiskMode ? 'text-red-400 font-bold' : 'text-slate-500'}`}>
                        <AlertCircle size={12} className="mr-1"/> 风险模式
                    </label>
                </div>
                <div className="flex items-center">
                    <input
                        type="checkbox"
                        id="pendingCheck"
                        className="w-4 h-4 bg-slate-900 border-amber-900 checked:bg-amber-600 focus:ring-amber-500 rounded-none"
                        checked={isPendingMode}
                        onChange={(e) => {
                            setIsPendingMode(e.target.checked);
                            setIsRiskMode(false);
                            setIsStatusMode(false);
                            handleFilterChange();
                        }}
                        disabled={isRiskMode}
                    />
                    <label htmlFor="pendingCheck" className={`ml-2 text-xs font-mono flex items-center ${isPendingMode ? 'text-amber-400 font-bold' : 'text-slate-500'}`}>
                        <Activity size={12} className="mr-1"/> 待发货模式
                    </label>
                </div>
            </div>
         </div>

         <div className="flex flex-col space-y-1 w-full lg:w-auto min-w-[200px] max-w-[300px]">
            <label className="text-[10px] font-bold text-cyan-500 uppercase font-mono">发货时间筛选</label>
            <div className="flex flex-col gap-2">
                <select 
                    className="bg-slate-900 border border-slate-700 text-slate-300 rounded-none px-3 py-2 text-sm focus:outline-none focus:border-cyan-500 font-mono max-w-[120px]"
                    value={dateFilter}
                    onChange={(e) => { setDateFilter(e.target.value); handleFilterChange(); }}
                >
                    {dateOptions.map(option => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                </select>
                {dateFilter === 'custom' && (
                    <div className="flex flex-wrap gap-2 items-center">
                        <input 
                            type="date" 
                            className="bg-slate-900 border border-slate-700 text-slate-300 rounded-none px-2 py-2 text-sm focus:outline-none focus:border-cyan-500 font-mono max-w-[120px]"
                            value={startDate}
                            onChange={(e) => { setStartDate(e.target.value); handleFilterChange(); }}
                            placeholder="开始日期"
                        />
                        <span className="flex items-center text-slate-500 text-xs">至</span>
                        <input 
                            type="date" 
                            className="bg-slate-900 border border-slate-700 text-slate-300 rounded-none px-2 py-2 text-sm focus:outline-none focus:border-cyan-500 font-mono max-w-[120px]"
                            value={endDate}
                            onChange={(e) => { setEndDate(e.target.value); handleFilterChange(); }}
                            placeholder="结束日期"
                        />
                    </div>
                )}
            </div>
         </div>

         <div className="flex flex-col space-y-1 w-full lg:w-auto min-w-[150px] max-w-[200px]">
            <label className="text-[10px] font-bold text-cyan-500 uppercase font-mono">目的地</label>
            <select 
              className="bg-slate-900 border border-slate-700 text-slate-300 rounded-none px-3 py-2 text-sm focus:outline-none focus:border-cyan-500 font-mono max-w-[200px]"
              value={destinationFilter}
              onChange={(e) => { setDestinationFilter(e.target.value); handleFilterChange(); }}
              disabled={isRiskMode}
            >
              <option value="all">所有目的地</option>
              {uniqueDestinations.map(dest => <option key={dest} value={dest}>{dest}</option>)}
            </select>
         </div>

         <div className="flex flex-col space-y-1 w-full lg:w-auto min-w-[150px] max-w-[200px]">
            <label className="text-[10px] font-bold text-cyan-500 uppercase font-mono">承运商</label>
            <select 
              className="bg-slate-900 border border-slate-700 text-slate-300 rounded-none px-3 py-2 text-sm focus:outline-none focus:border-cyan-500 font-mono max-w-[200px]"
              value={carrierFilter}
              onChange={(e) => { setCarrierFilter(e.target.value); handleFilterChange(); }}
              disabled={isRiskMode}
            >
              <option value="all">所有承运商</option>
              {uniqueCarriers.map(carrier => <option key={carrier} value={carrier}>{carrier}</option>)}
            </select>
         </div>

         <div className="flex flex-col space-y-1 w-full lg:w-auto min-w-[150px] max-w-[200px]">
            <label className="text-[10px] font-bold text-cyan-500 uppercase font-mono">预警状态</label>
            <select 
              className="bg-slate-900 border border-slate-700 text-slate-300 rounded-none px-3 py-2 text-sm focus:outline-none focus:border-cyan-500 font-mono max-w-[200px]"
              value={warningFilter}
              onChange={(e) => { setWarningFilter(e.target.value); handleFilterChange(); }}
              disabled={isRiskMode}
            >
              <option value="all">所有状态</option>
              {Object.values(WarningStatus).map(status => <option key={status} value={status}>{WARNING_STATUS_MAP[status]}</option>)}
            </select>
         </div>

         <div className="flex flex-col space-y-1 w-full lg:w-auto min-w-[150px] max-w-[200px]">
            <label className="text-[10px] font-bold text-cyan-500 uppercase font-mono">处理状态</label>
            <select 
              className="bg-slate-900 border border-slate-700 text-slate-300 rounded-none px-3 py-2 text-sm focus:outline-none focus:border-cyan-500 font-mono max-w-[200px]"
              value={processingFilter}
              onChange={(e) => { setProcessingFilter(e.target.value); handleFilterChange(); }}
            >
              <option value="all">所有状态</option>
              <option value="processed">已处理</option>
              <option value="unprocessed">未处理</option>
            </select>
         </div>
      </div>

      {/* Table */}
      <div className="flex-1 tech-card tech-border overflow-hidden flex flex-col z-10">
        <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
                <thead>
                    <tr className="bg-slate-900/50 border-b border-slate-700 text-cyan-500">
                        <th className="p-4 text-xs font-mono uppercase tracking-widest">物流单号</th>
                        <th className="p-4 text-xs font-mono uppercase tracking-widest">运输进度</th>
                        <th className="p-4 text-xs font-mono uppercase tracking-widest">客户名称</th>
                        <th className="p-4 text-xs font-mono uppercase tracking-widest">目的地</th>
                        <th className="p-4 text-xs font-mono uppercase tracking-widest">处理状态</th>
                        <th className="p-4 text-xs font-mono uppercase tracking-widest">备注摘要</th>
                        <th className="p-4 text-xs font-mono uppercase tracking-widest">下单日期</th>
                        <th className="p-4 text-xs font-mono uppercase tracking-widest">计划发货日</th>
                        <th className="p-4 text-xs font-mono uppercase tracking-widest">操作</th>
                    </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                    {orders.length === 0 ? (
                        <tr><td colSpan={9} className="p-8 text-center text-slate-500 font-mono">暂无数据</td></tr>
                    ) : (
                        orders.map(order => {
                            const risk = isRisk(order);
                            const progress = getProgress(order.status);
                            const latestRemark = order.remarks && Array.isArray(order.remarks) && order.remarks.length > 0 
                                ? order.remarks[order.remarks.length - 1] 
                                : null;
                            const remarkSummary = latestRemark ? (latestRemark.content || '') : '无';
                            return (
                                <tr 
                                  key={order.id} 
                                  className={`hover:bg-cyan-900/10 transition ${risk ? 'bg-red-950/10 hover:bg-red-900/20' : ''}`}
                                >
                                    <td className="p-4 text-sm font-mono text-cyan-400 tracking-wider">
                                        <div className="flex items-center group">
                                            <span className="truncate">{order.order_number}</span>
                                            <button
                                                onClick={(e) => { e.stopPropagation(); handleCopy(order.order_number, `order-${order.id}`); }}
                                                className="ml-1 p-0.5 text-slate-600 hover:text-cyan-400 transition opacity-0 group-hover:opacity-100 flex-shrink-0"
                                                title="复制单号"
                                            >
                                                {copiedKey === `order-${order.id}` ? <Check size={14} className="text-green-400" /> : <Copy size={14} />}
                                            </button>
                                        </div>
                                    </td>
                                    <td className="p-4 w-48">
                                        {/* Visual Progress Bar */}
                                        <div className="flex flex-col">
                                            <div className="flex justify-between text-[10px] text-slate-400 font-mono mb-1">
                                                <span>{ORDER_STATUS_MAP[order.status]}</span>
                                                {risk && <span className="text-red-500 font-bold flex items-center"><AlertCircle size={8} className="mr-0.5"/> 延误</span>}
                                            </div>
                                            <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                                                <div 
                                                    className={`h-full ${progress.color} shadow-[0_0_8px_currentColor] transition-all duration-500`} 
                                                    style={{ width: progress.width }}
                                                ></div>
                                            </div>
                                        </div>
                                    </td>
                                    <td className="p-4 text-sm text-slate-300 max-w-xs truncate">
                                        {order.details?.recipient || 'N/A'}
                                    </td>
                                    <td className="p-4 text-sm text-slate-300 max-w-[200px] truncate whitespace-nowrap overflow-hidden text-ellipsis">
                                        <div className="flex items-center group" title={order.details?.destination || 'N/A'}>
                                            <span className="truncate">{order.details?.destination || 'N/A'}</span>
                                            {order.details?.destination && (
                                                <button
                                                    onClick={(e) => { e.stopPropagation(); handleCopy(order.details.destination, `dest-${order.id}`); }}
                                                    className="ml-1 p-0.5 text-slate-600 hover:text-cyan-400 transition opacity-0 group-hover:opacity-100 flex-shrink-0"
                                                    title="复制地址"
                                                >
                                                    {copiedKey === `dest-${order.id}` ? <Check size={14} className="text-green-400" /> : <Copy size={14} />}
                                                </button>
                                            )}
                                        </div>
                                    </td>
                                    <td className="p-4">
                                        {order.processing_status === 'processed' ? (
                                            <div className="flex items-center text-green-400">
                                                <CheckCircle size={16} className="mr-1" />
                                                <span className="text-sm font-mono">已处理</span>
                                            </div>
                                        ) : (
                                            <div className="flex items-center text-slate-400">
                                                <Circle size={16} className="mr-1" />
                                                <span className="text-sm font-mono">未处理</span>
                                            </div>
                                        )}
                                    </td>
                                    <td className="p-4 text-sm text-slate-300 max-w-[150px] truncate" title={latestRemark ? latestRemark.content : '点击添加备注'}>
                                        <div className="flex items-center group">
                                            {latestRemark ? (
                                                <>
                                                    <MessageCircle size={14} className="mr-1 text-cyan-500 flex-shrink-0" />
                                                    <span className="truncate">{remarkSummary}</span>
                                                    <button
                                                        onClick={(e) => { e.stopPropagation(); handleCopy(latestRemark.content, `remark-${order.id}`); }}
                                                        className="ml-1 p-0.5 text-slate-600 hover:text-cyan-400 transition opacity-0 group-hover:opacity-100 flex-shrink-0"
                                                        title="复制备注"
                                                    >
                                                        {copiedKey === `remark-${order.id}` ? <Check size={14} className="text-green-400" /> : <Copy size={14} />}
                                                    </button>
                                                </>
                                            ) : (
                                                <button
                                                    onClick={(e) => openRemarkModal(e, order)}
                                                    className="text-cyan-500/70 hover:text-cyan-400 text-xs font-mono transition flex items-center"
                                                >
                                                    <MessageCircle size={12} className="mr-1" />
                                                    添加备注
                                                </button>
                                            )}
                                        </div>
                                    </td>
                                    <td className="p-4 text-xs text-slate-400 font-mono whitespace-nowrap">
                                        {order.details?.order_date ? new Date(order.details.order_date).toLocaleDateString() : 'N/A'}
                                    </td>
                                    <td className="p-4 text-xs text-slate-400 font-mono whitespace-nowrap">
                                        {order.details?.planned_ship_date ? new Date(order.details.planned_ship_date).toLocaleDateString() : 'N/A'}
                                    </td>
                                    <td className="p-4">
                                        <Link to={`/order/${order.id}`} className="text-slate-500 hover:text-cyan-400 transition-colors">
                                            <ChevronRight size={18} />
                                        </Link>
                                    </td>
                                </tr>
                            );
                        })
                    )}
                </tbody>
            </table>
        </div>
        
        {/* 分页控件 */}
        {orders.length > 0 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-slate-700 bg-slate-900/50">
            <div className="text-sm text-slate-400 font-mono">
              共 <span className="text-cyan-400">{pagination.total}</span> 条记录，当前显示第 <span className="text-cyan-400">{pagination.page}</span> / <span className="text-cyan-400">{pagination.totalPages || 1}</span> 页
            </div>
            <div className="flex items-center space-x-2">
              <button
                onClick={() => handlePageChange(currentPage - 1)}
                disabled={currentPage <= 1}
                className="px-3 py-1 text-sm bg-slate-800 border border-slate-700 text-slate-300 hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed rounded"
              >
                上一页
              </button>
              <span className="text-sm text-slate-400 font-mono">
                第 <span className="text-cyan-400">{currentPage}</span> / <span className="text-cyan-400">{pagination.totalPages || 1}</span> 页
              </span>
              <button
                onClick={() => handlePageChange(currentPage + 1)}
                disabled={currentPage >= pagination.totalPages}
                className="px-3 py-1 text-sm bg-slate-800 border border-slate-700 text-slate-300 hover:bg-slate-700 disabled:opacity-50 disabled:cursor-not-allowed rounded"
              >
                下一页
              </button>
            </div>
          </div>
        )}
      </div>

      {remarkModal.visible && remarkModal.order && (
        <div className="fixed inset-0 z-50 flex items-center justify-center">
          <div className={`absolute inset-0 bg-black/60 backdrop-blur-sm transition-opacity duration-300 ${remarkModal.visible ? 'opacity-100' : 'opacity-0'}`} onClick={closeRemarkModal}></div>
          <div
            ref={modalRef}
            className={`relative tech-card tech-border p-6 w-full max-w-lg mx-4 transition-all duration-300 ${remarkModal.visible ? 'opacity-100 scale-100 translate-y-0' : 'opacity-0 scale-95 translate-y-4'}`}
          >
            <div className="flex items-center justify-between mb-4 border-b border-slate-700 pb-3">
              <h3 className="text-lg font-bold text-white font-mono tracking-widest flex items-center">
                <MessageCircle size={18} className="mr-2 text-cyan-400" />
                添加备注
              </h3>
              <button onClick={closeRemarkModal} className="text-slate-500 hover:text-slate-300 transition p-1">
                <X size={18} />
              </button>
            </div>

            <div className="mb-3 text-xs text-slate-500 font-mono space-y-1">
              <p>订单号: <span className="text-cyan-400">{remarkModal.order.order_number}</span></p>
              <p>客户: <span className="text-slate-300">{remarkModal.order.customer_name}</span></p>
            </div>

            <textarea
              className="w-full bg-slate-900 border border-slate-700 text-slate-300 rounded-none p-3 min-h-[120px] font-mono text-sm focus:outline-none focus:border-cyan-500 transition resize-y"
              placeholder="请输入备注内容..."
              value={remarkText}
              onChange={(e) => setRemarkText(e.target.value)}
              autoFocus
            ></textarea>

            <div className="flex justify-end gap-3 mt-4">
              <button
                onClick={closeRemarkModal}
                className="px-4 py-2 bg-slate-800 border border-slate-600 text-slate-400 hover:text-white hover:bg-slate-700 transition font-mono text-sm"
                disabled={isSavingRemark}
              >
                取消
              </button>
              <button
                onClick={handleSaveRemark}
                disabled={!remarkText.trim() || isSavingRemark}
                className={`px-4 py-2 border transition font-mono text-sm ${
                  remarkSaveSuccess
                    ? 'bg-green-900/30 border-green-700 text-green-400'
                    : 'bg-cyan-900/30 hover:bg-cyan-800/50 border-cyan-700 text-cyan-400 disabled:opacity-50 disabled:cursor-not-allowed'
                }`}
              >
                {isSavingRemark ? '保存中...' : remarkSaveSuccess ? '保存成功 ✓' : '保存备注'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};