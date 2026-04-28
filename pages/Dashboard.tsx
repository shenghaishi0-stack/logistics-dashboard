import React, { useState, useEffect, useCallback } from 'react';
import { useLogisticsStore } from '../services/store';
import { DEPARTMENTS, OrderStatus, WarningStatus, DEPARTMENT_DICT } from '../types';
import { StatCard } from '../components/StatCard';
import { Truck, Package, CheckCircle, AlertOctagon, AlertTriangle, Activity, PieChart as PieIcon, TrendingUp, AlertCircle, PackageCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { 
  XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, 
  PieChart, Pie, AreaChart, Area, CartesianGrid, Legend 
} from 'recharts';
import { apiService } from '../services/api';

export const Dashboard: React.FC = () => {
  const navigate = useNavigate();
  const { orders, fetchAllOrders, auth } = useLogisticsStore();
  const currentDeptIndex = -1; // 固定为-1，只显示全集团物流总览
  const { isAuthenticated } = auth;
  const [selectedCustomer, setSelectedCustomer] = useState<string>('all');
  const [customersWithPending, setCustomersWithPending] = useState<{ customer_name: string; pending_count: number }[]>([]);
  const [loadingCustomers, setLoadingCustomers] = useState(false);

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

  // 加载订单数据
  useEffect(() => {
    // 只有在用户已登录的情况下才获取订单数据
    if (isAuthenticated) {
      fetchAllOrders();
    }
  }, [fetchAllOrders, isAuthenticated]);

  // 组件挂载时获取客户待发货数量
  useEffect(() => {
    fetchCustomersWithPending();
  }, [fetchCustomersWithPending]);

  // 当订单列表更新时，重新获取客户待发货数量
  useEffect(() => {
    // 延迟更新，避免频繁请求
    const timer = setTimeout(() => {
      fetchCustomersWithPending();
    }, 1000);
    return () => clearTimeout(timer);
  }, [orders, fetchCustomersWithPending]);

  const currentDeptName = '集团总部 // 全局总览';
  
  // 生成唯一客户/项目列表
  const uniqueCustomers = [...new Set(orders.filter(o => !o.is_archived).map(o => o.customer_name).filter(Boolean))].sort();
  
  // 根据选择的客户/项目过滤订单
  const targetOrders = orders.filter(o => {
    if (o.is_archived) return false;
    if (selectedCustomer === 'all') return true;
    return o.customer_name === selectedCustomer;
  });
  
  const stats = {
    key: 'all',
    name: '全部部门',
    total: targetOrders.length,
    [OrderStatus.PENDING]: 0,
    [OrderStatus.IN_TRANSIT]: 0,
    [OrderStatus.DELIVERED]: 0,
    [OrderStatus.AGENT_PICKUP]: 0,
    [OrderStatus.RETURNED]: 0,
    [OrderStatus.EXCEPTION]: 0,
    completedOrders: 0,
    warningCount: 0,
    delayShipmentCount: 0,
    transitAbnormalCount: 0
  };

  targetOrders.forEach(o => {
    stats[o.status]++;

    if (o.status === OrderStatus.DELIVERED || o.status === OrderStatus.AGENT_PICKUP || o.status === OrderStatus.RETURNED) {
      stats.completedOrders++;
    }

    if (o.warning_status !== WarningStatus.NONE || o.status === OrderStatus.EXCEPTION) {
      stats.warningCount++;
    }

    if (o.warning_status === WarningStatus.TRANSIT_ABNORMAL || o.status === OrderStatus.EXCEPTION) {
      stats.transitAbnormalCount++;
    }
  });

  // 饼图数据
  const pieData = [
    { name: '待发货', value: stats[OrderStatus.PENDING], color: '#f59e0b' },
    { name: '运输中', value: stats[OrderStatus.IN_TRANSIT], color: '#3b82f6' },
    { name: '已签收', value: stats[OrderStatus.DELIVERED], color: '#22c55e' },
    { name: '代收', value: stats[OrderStatus.AGENT_PICKUP], color: '#a78bfa' },
    { name: '已退回', value: stats[OrderStatus.RETURNED], color: '#ef4444' },
    { name: '运输异常', value: stats[OrderStatus.EXCEPTION], color: '#ec4899' },
  ].filter(item => item.value > 0);

  // 基于实际订单数据生成趋势图数据
  const trendData = [];
  if (orders.length > 0) {
    // 收集所有订单的日期信息
    const allDates = orders.flatMap(order => {
      const dates = [new Date(order.created_at), new Date(order.updated_at)];
      // 新增：使用物流轨迹信息中的最后一条时间记录作为发货日期（timeline按新到旧排列）
      if (order.details?.timeline?.length) {
        const lastTimeline = order.details.timeline[order.details.timeline.length - 1];
        if (lastTimeline?.timestamp) {
          dates.push(new Date(lastTimeline.timestamp));
        }
      }
      if (order.status_history?.length) {
        order.status_history.forEach(h => dates.push(new Date(h.timestamp)));
      }
      return dates;
    });
    
    // 确定最新日期
    const latestDate = new Date(Math.max(...allDates.map(date => date.getTime())));

    // 生成近7天的数据（包含最新时间当天在内的连续七天）
    for (let i = 6; i >= 0; i--) {
      const date = new Date(latestDate);
      date.setDate(latestDate.getDate() - i);
      const dateStr = date.toISOString().split('T')[0];

      let shippedCount = 0;
      let exceptionCount = 0;

      orders.forEach(order => {
        if (order.is_archived) return false;
        if (selectedCustomer !== 'all' && order.customer_name !== selectedCustomer) return;

        // 原有的发货日期识别逻辑（保留作为注释）
        /*
        const createdDate = new Date(order.created_at).toISOString().split('T')[0];

        if (createdDate === dateStr) {
          if (order.status === OrderStatus.IN_TRANSIT) shippedCount++;
          if (order.status === OrderStatus.EXCEPTION || order.warning_status !== WarningStatus.NONE) exceptionCount++;
        }

        if (order.status_history?.length) {
          order.status_history.forEach(h => {
            const hDate = new Date(h.timestamp).toISOString().split('T')[0];
            if (hDate !== dateStr) return;
            if (h.from === OrderStatus.PENDING && h.to === OrderStatus.IN_TRANSIT) shippedCount++;
            if (h.to === OrderStatus.EXCEPTION) exceptionCount++;
          });
        }
        */

        // 新的发货日期识别规则：使用物流轨迹信息中的最后一条时间记录作为发货日期
        if (order.details?.timeline?.length) {
          const lastTimeline = order.details.timeline[order.details.timeline.length - 1];
          if (lastTimeline?.timestamp) {
            const shipDate = new Date(lastTimeline.timestamp).toISOString().split('T')[0];
            if (shipDate === dateStr) {
              shippedCount++;
            }
          }
        }

        // 异常数量统计保持不变
        const createdDate = new Date(order.created_at).toISOString().split('T')[0];
        if (createdDate === dateStr) {
          if (order.status === OrderStatus.EXCEPTION || order.warning_status !== WarningStatus.NONE) exceptionCount++;
        }

        if (order.status_history?.length) {
          order.status_history.forEach(h => {
            const hDate = new Date(h.timestamp).toISOString().split('T')[0];
            if (hDate !== dateStr) return;
            if (h.to === OrderStatus.EXCEPTION) exceptionCount++;
          });
        }
      });

      trendData.push({ date: dateStr, 发货数量: shippedCount, 异常数量: exceptionCount });
    }
  }

  // 风险订单
  const riskOrders = orders.filter(o => {
    if (o.is_archived) return false;
    if (selectedCustomer !== 'all' && o.customer_name !== selectedCustomer) return false;
    return o.warning_status !== WarningStatus.NONE || o.status === OrderStatus.EXCEPTION;
  });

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

  return (
    <div className="h-full flex flex-col font-sans overflow-hidden">
      {/* 1. 顶部状态栏 - 固定高度 */}
      <div className="bg-slate-900/50 backdrop-blur-md px-6 py-3 border-b border-cyan-900/30 flex justify-between items-center z-20 flex-shrink-0 h-16">
        <div className="flex flex-col">
          <div className="flex items-center space-x-3">
             <Activity className="text-cyan-400 animate-pulse" size={24} />
             <h2 className="text-2xl font-bold text-white tracking-widest font-mono uppercase">
                全集团物流总览
             </h2>
             <div className="ml-4 flex items-center space-x-3">
               <select
                 value={selectedCustomer}
                 onChange={(e) => setSelectedCustomer(e.target.value)}
                 onFocus={fetchCustomersWithPending}
                 className="bg-slate-800/80 border border-cyan-700 text-cyan-400 text-sm font-mono px-3 py-1 rounded focus:outline-none focus:ring-2 focus:ring-cyan-500"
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
               <div className="flex items-center space-x-2 text-xs text-slate-400 font-mono">
                 <span className="text-green-400">✓ 已完成</span>
                 <span className="text-amber-400">○ 待发货</span>
               </div>
             </div>
          </div>
          <div className="flex items-center space-x-4 mt-1">
              <p className="text-xs text-cyan-600 font-mono">
                 <span className="text-cyan-400">数据接入:</span> 实时流 (Live Stream)
              </p>
              {selectedCustomer !== 'all' && (
                <p className="text-xs text-cyan-400 font-mono">
                  <span className="text-cyan-400">当前项目:</span> {selectedCustomer}
                </p>
              )}
          </div>
        </div>
        <div className="text-right">
           <div className="text-3xl font-mono font-bold text-cyan-400 drop-shadow-[0_0_8px_rgba(34,211,238,0.5)] leading-none">
             {new Date().toLocaleTimeString()}
           </div>
           <div className="text-xs text-slate-500 font-mono tracking-widest mt-1">
             {new Date().toLocaleDateString()} {['周日','周一','周二','周三','周四','周五','周六'][new Date().getDay()]}
           </div>
        </div>
      </div>

      {/* 2. 核心内容区 - 自适应高度，不允许滚动 */}
      <div className="flex-1 p-4 overflow-hidden grid grid-rows-[auto_1fr] gap-4 min-h-0">
        
        {/* Row 1: 关键指标卡 (KPI) - 高度自适应内容 */}
        <div className="grid grid-cols-6 gap-4 flex-shrink-0">
          <StatCard 
            title="待发货" 
            count={stats[OrderStatus.PENDING]} 
            total={stats.total} 
            colorClass="amber-500" 
            icon={<Package size={48} />}
            onClick={() => navigate('/departments?filter=pending')}
          />
          <StatCard 
            title="运输中" 
            count={stats[OrderStatus.IN_TRANSIT]} 
            total={stats.total} 
            colorClass="blue-500" 
            icon={<Truck size={48} />}
            onClick={() => navigate('/departments?filter=in_transit')}
          />
          <StatCard 
            title="已签收" 
            count={stats[OrderStatus.DELIVERED]} 
            total={stats.total} 
            colorClass="green-500" 
            icon={<CheckCircle size={48} />}
            onClick={() => navigate('/departments?filter=delivered')}
          />
          <StatCard
            title="代收"
            count={stats[OrderStatus.AGENT_PICKUP]}
            total={stats.total}
            colorClass="purple-500"
            icon={<PackageCheck size={48} />}
            onClick={() => navigate('/departments?filter=agent_pickup')}
          />
          <StatCard
            title="已退回"
            count={stats[OrderStatus.RETURNED]}
            total={stats.total}
            colorClass="red-500"
            icon={<AlertOctagon size={48} />}
            onClick={() => navigate('/departments?filter=returned')}
          />
          {/* ❌ 注释掉延迟发货显示卡片
          <StatCard
            title="延迟发货"
            count={stats.delayShipmentCount}
            total={stats.warningCount}
            colorClass="orange-500"
            icon={<AlertTriangle size={48} />}
          />
          */}
          <StatCard
            title="运输异常"
            count={stats[OrderStatus.EXCEPTION]}
            total={stats.total}
            colorClass="pink-500"
            icon={<AlertCircle size={48} />}
            onClick={() => navigate('/departments?filter=exception')}
          />
        </div>

        {/* Row 2: 图表层 (填充剩余空间) */}
        <div className="grid grid-cols-4 gap-4 min-h-0">
            {/* 状态占比 */}
            <div className="tech-card tech-border p-4 flex flex-col col-span-1">
                <h3 className="text-sm font-bold text-cyan-100 flex items-center mb-2 font-mono tracking-wider">
                    <PieIcon className="mr-2 text-cyan-500" size={16} />
                    状态占比分析
                </h3>
                <div className="flex-1 min-h-0 relative">
                    {pieData.length > 0 ? (
                        <ResponsiveContainer width="100%" height="100%" minWidth={150} minHeight={150}>
                            <PieChart>
                                <Pie
                                    data={pieData}
                                    cx="50%"
                                    cy="50%"
                                    innerRadius="50%"
                                    outerRadius="70%"
                                    paddingAngle={5}
                                    dataKey="value"
                                    stroke="none"
                                >
                                    {pieData.map((entry, index) => (
                                        <Cell key={`cell-${index}`} fill={entry.color} />
                                    ))}
                                </Pie>
                                <Tooltip
                                    contentStyle={{backgroundColor: '#0f172a', borderColor: '#1e293b', color: '#f8fafc', borderRadius: '4px', fontSize: '12px'}}
                                    itemStyle={{color: '#f8fafc'}}
                                />
                                <Legend
                                    verticalAlign="bottom"
                                    height={36}
                                    iconType="circle"
                                    formatter={(value) => <span className="text-slate-400 text-xs ml-1">{value}</span>}
                                />
                            </PieChart>
                        </ResponsiveContainer>
                    ) : (
                        <div className="w-full h-full flex items-center justify-center text-slate-500 text-sm">
                            暂无数据
                        </div>
                    )}
                </div>
            </div>

            {/* 趋势图 */}
            <div className="tech-card tech-border p-4 flex flex-col col-span-2">
                 <h3 className="text-sm font-bold text-cyan-100 flex items-center mb-2 font-mono tracking-wider">
                    <TrendingUp className="mr-2 text-cyan-500" size={16} />
                    近七日发货/异常趋势
                </h3>
                <div className="flex-1 min-h-0 relative">
                    {trendData.length > 0 ? (
                        <ResponsiveContainer width="100%" height="100%" minWidth={200} minHeight={200}>
                            <AreaChart data={trendData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                                <defs>
                                    <linearGradient id="colorOrders" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor="#06b6d4" stopOpacity={0.3}/>
                                        <stop offset="95%" stopColor="#06b6d4" stopOpacity={0}/>
                                    </linearGradient>
                                    <linearGradient id="colorRisk" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor="#ef4444" stopOpacity={0.3}/>
                                        <stop offset="95%" stopColor="#ef4444" stopOpacity={0}/>
                                    </linearGradient>
                                </defs>
                                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                                <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 10}} />
                                <YAxis axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 10}} />
                                <Tooltip
                                    contentStyle={{backgroundColor: '#0f172a', borderColor: '#1e293b', color: '#f8fafc', fontSize: '12px'}}
                                />
                                <Area type="monotone" dataKey="发货数量" stroke="#06b6d4" fillOpacity={1} fill="url(#colorOrders)" name="发货数量" />
                                <Area type="monotone" dataKey="异常数量" stroke="#ef4444" fillOpacity={1} fill="url(#colorRisk)" name="异常数量" />
                            </AreaChart>
                        </ResponsiveContainer>
                    ) : (
                        <div className="w-full h-full flex items-center justify-center text-slate-500 text-sm">
                            暂无数据
                        </div>
                    )}
                </div>
            </div>

            {/* 风险概览 */}
            <div className="bg-red-950/20 border border-red-900/50 p-4 flex flex-col justify-center relative overflow-hidden group col-span-1">
                <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,_var(--tw-gradient-stops))] from-red-900/10 to-transparent animate-pulse"></div>
                <div className="relative z-10 flex flex-col items-center justify-center h-full">
                    <AlertTriangle size={32} className="text-red-500 mb-2 animate-bounce" />
                    <h3 className="text-sm font-bold tracking-widest font-mono text-red-500">总预警数</h3>
                    <span className="text-6xl font-mono font-bold text-white drop-shadow-[0_0_15px_rgba(239,68,68,0.5)] my-2">
                        {stats.warningCount}
                    </span>
                    <div className="text-center text-xs text-red-400 space-y-1 mb-2">
                        <div>运输异常: {stats.transitAbnormalCount}</div>
                    </div>
                    <button
                    onClick={() => navigate('/departments?filter=risk')}
                    className="mt-2 px-4 py-1 bg-red-600/20 hover:bg-red-600/40 border border-red-600 text-red-400 font-mono text-xs transition-all w-full text-center"
                    >
                        查看详情
                    </button>
                </div>
            </div>
        </div>

      </div>

      {/* 3. 底部滚动警报栏 - 固定高度 */}
      <div className="h-10 bg-black/80 border-t border-red-900/50 text-white flex items-center overflow-hidden relative z-30 flex-shrink-0">
        <div className="bg-red-900/80 px-4 h-full flex items-center font-bold z-10 shrink-0 font-mono text-sm tracking-widest shadow-[0_0_10px_rgba(220,38,38,0.5)]">
          风险预警实时播报
        </div>
        <div className="flex-1 overflow-hidden relative">
            <div className="animate-[ticker_30s_linear_infinite] absolute top-0 h-full flex items-center whitespace-nowrap">
                {riskOrders.length === 0 ? (
                    <div className="flex items-center space-x-12 px-4">
                        <span className="text-green-500 font-mono text-sm flex items-center whitespace-nowrap">
                            <CheckCircle size={14} className="mr-2"/> 系统运行正常 // 所有订单流转顺畅 // 暂无滞留风险
                        </span>
                        {/* 重复文本以实现无缝滚动效果 */}
                        <span className="text-green-500 font-mono text-sm flex items-center whitespace-nowrap">
                            <CheckCircle size={14} className="mr-2"/> 系统运行正常 // 所有订单流转顺畅 // 暂无滞留风险
                        </span>
                    </div>
                ) : (
                    <div className="flex items-center space-x-12 px-4">
                        {riskOrders.map(order => (
                            <span key={order.id} className={`font-mono text-sm flex items-center whitespace-nowrap text-red-400`}>
                               {/* ❌ 注释掉延迟发货的判断逻辑，统一显示为运输异常 */}
                               {/* {order.warning_status === WarningStatus.DELAY_SHIPMENT ? (
                                   <AlertTriangle size={14} className="mr-2"/>
                               ) : (
                                   <AlertCircle size={14} className="mr-2"/>
                               )} */}
                               <AlertCircle size={14} className="mr-2"/>
                               [{order.department_key}] 单号: {order.order_number} ({order.customer_name}) -
                               {/* ❌ 注释掉延迟发货的显示逻辑，统一显示为运输异常 */}
                               {/* {order.warning_status === WarningStatus.DELAY_SHIPMENT ? '延迟发货' : '运输异常'} */}
                               运输异常
                            </span>
                        ))}
                        {/* 复制一遍风险订单以实现无缝滚动 */}
                        {riskOrders.map(order => (
                            <span key={`dup-${order.id}`} className={`font-mono text-sm flex items-center whitespace-nowrap text-red-400`}>
                               {/* ❌ 注释掉延迟发货的判断逻辑，统一显示为运输异常 */}
                               {/* {order.warning_status === WarningStatus.DELAY_SHIPMENT ? (
                                   <AlertTriangle size={14} className="mr-2"/>
                               ) : (
                                   <AlertCircle size={14} className="mr-2"/>
                               )} */}
                               <AlertCircle size={14} className="mr-2"/>
                               [{order.department_key}] 单号: {order.order_number} ({order.customer_name}) -
                               {/* ❌ 注释掉延迟发货的显示逻辑，统一显示为运输异常 */}
                               {/* {order.warning_status === WarningStatus.DELAY_SHIPMENT ? '延迟发货' : '运输异常'} */}
                               运输异常
                            </span>
                        ))}
                    </div>
                )}
            </div>
        </div>
      </div>
    </div>
  );
};