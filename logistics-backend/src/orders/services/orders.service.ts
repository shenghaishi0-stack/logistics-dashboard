import {
  Injectable,
  NotFoundException,
  Logger,
  forwardRef,
  Inject,
} from '@nestjs/common';
import { InjectRepository, InjectDataSource } from '@nestjs/typeorm';
import { Repository, EntityManager, DataSource } from 'typeorm';
import { Order, OrderStatus, WarningStatus, ProcessingStatus } from '../entities/order.entity';
import { TaskExecution, TaskType, TaskStatus } from '../../tasks/entities/task-execution.entity';
import { v4 as uuidv4 } from 'uuid';
import * as XLSX from 'xlsx';
import * as Papa from 'papaparse';
import { LogisticsQueryService } from '../../logistics-proxy/services/logistics-query.service';
import { TrackingNumberRecognitionService } from '../../logistics-proxy/services/tracking-number-recognition.service';
import { LogisticsUtilService } from '../../logistics-proxy/utils/logistics-util.service';
import { OperationLogsService } from '../../operation-logs/services/operation-logs.service';
import { FailedExportService } from '../../tasks/services/failed-export.service';

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @InjectRepository(Order)
    private ordersRepository: Repository<Order>,
    @InjectRepository(TaskExecution)
    private taskExecutionRepository: Repository<TaskExecution>,
    @InjectDataSource()
    private dataSource: DataSource,
    @Inject(forwardRef(() => LogisticsQueryService))
    private readonly logisticsQueryService: LogisticsQueryService,
    private readonly trackingNumberRecognitionService: TrackingNumberRecognitionService,
    private readonly logisticsUtilService: LogisticsUtilService,
    private readonly operationLogsService: OperationLogsService,
    private readonly failedExportService: FailedExportService,
  ) {}

  async getOrders(query: any): Promise<any> {
    const {
      page = 1,
      limit = 100000,
      department_key,
      status,
      warning_status,
      processing_status,
      customer_name,
      carrier,
      search,
      is_archived = false,
      date_filter,
      start_date,
      end_date,
      destination,
      risk_mode,
    } = query;
    const offset = (page - 1) * limit;

    const queryBuilder = this.ordersRepository
      .createQueryBuilder('order')
      .where('order.is_archived = :isArchived', {
        isArchived: is_archived === 'true' || is_archived === true || false,
      });

    if (department_key) {
      queryBuilder.andWhere('order.department_key = :departmentKey', {
        departmentKey: department_key,
      });
    }

    if (status) {
      console.log(`OrdersService.getOrders: 应用状态筛选 status=${status}`);
      queryBuilder.andWhere('order.status = :status', { status });
    }

    if (warning_status) {
      queryBuilder.andWhere('order.warning_status = :warningStatus', {
        warningStatus: warning_status,
      });
    }

    if (risk_mode === 'true' || risk_mode === true) {
      queryBuilder.andWhere(
        '(order.warning_status = :transitAbnormal OR order.status = :exceptionStatus)',
        {
          transitAbnormal: 'transit_abnormal',
          exceptionStatus: 'exception',
        },
      );
    }

    if (processing_status) {
      queryBuilder.andWhere('order.processing_status = :processingStatus', {
        processingStatus: processing_status,
      });
    }

    if (customer_name && customer_name !== 'all') {
      queryBuilder.andWhere('order.customer_name = :customerName', {
        customerName: customer_name,
      });
    }

    if (carrier && carrier !== 'all') {
      queryBuilder.andWhere('order.carrier = :carrier', { carrier });
    }

    if (destination && destination !== 'all') {
      queryBuilder.andWhere('JSON_EXTRACT(order.details, "$.destination") = :destination', {
        destination: `"${destination}"`,
      });
    }

    if (search) {
      queryBuilder.andWhere(
        '(order.order_number LIKE :search OR order.customer_name LIKE :search OR JSON_EXTRACT(order.details, "$.destination") LIKE :search)',
        { search: `%${search}%` },
      );
    }

    if (date_filter) {
      const now = new Date();
      let startDate: Date;
      const endDateObj = new Date(now);
      endDateObj.setHours(23, 59, 59, 999);

      switch (date_filter) {
        case 'today':
          startDate = new Date(now.setHours(0, 0, 0, 0));
          break;
        case 'week':
          startDate = new Date(now);
          startDate.setDate(startDate.getDate() - 7);
          break;
        case 'month':
          startDate = new Date(now);
          startDate.setDate(startDate.getDate() - 30);
          break;
        case 'custom':
          startDate = start_date ? new Date(start_date) : new Date(0);
          if (end_date) {
            const customEnd = new Date(end_date);
            customEnd.setHours(23, 59, 59, 999);
            queryBuilder.andWhere('order.created_at <= :customEndDate', {
              customEndDate: customEnd,
            });
          }
          break;
        default:
          startDate = new Date(0);
      }

      if (date_filter !== 'custom') {
        queryBuilder.andWhere('order.created_at >= :startDate', {
          startDate,
        });
      } else if (start_date) {
        queryBuilder.andWhere('order.created_at >= :startDate', {
          startDate: new Date(start_date),
        });
      }
    }

    const [orders, total] = await queryBuilder
      .skip(offset)
      .take(Number(limit))
      .orderBy('order.created_at', 'DESC')
      .getManyAndCount();

    return {
      orders,
      pagination: {
        total,
        page: Number(page),
        limit: Number(limit),
        totalPages: Math.ceil(total / Number(limit)),
      },
    };
  }

  async getOrderById(id: number): Promise<Order> {
    const order = await this.ordersRepository.findOne({ where: { id } });
    if (!order) {
      throw new NotFoundException(`ID为${id}的订单不存在`);
    }
    return order;
  }

  async getOrderByOrderNumber(orderNumber: string): Promise<Order | null> {
    const normalizedNumber = orderNumber ? orderNumber.trim() : '';
    return await this.ordersRepository.findOne({
      where: { order_number: normalizedNumber },
    });
  }

  async updateOrder(id: number, orderData: any): Promise<Order> {
    const order = await this.getOrderById(id);

    // 更新订单信息
    Object.assign(order, orderData);

    const savedOrders = await this.ordersRepository.save(order);
    // 安全处理TypeORM可能返回的数组结果
    const savedOrder = Array.isArray(savedOrders)
      ? savedOrders[0]
      : savedOrders;
    if (!savedOrder) {
      throw new Error('订单更新失败，未返回有效的订单数据');
    }
    return savedOrder;
  }

  async createOrder(orderData: any): Promise<Order> {
    const newOrder = this.ordersRepository.create(orderData);
    const savedOrders = await this.ordersRepository.save(newOrder);
    // 安全处理TypeORM可能返回的数组结果
    const savedOrder = Array.isArray(savedOrders)
      ? savedOrders[0]
      : savedOrders;
    if (!savedOrder) {
      throw new Error('订单创建失败，未返回有效的订单数据');
    }
    return savedOrder;
  }

  async updateOrderStatus(id: number, statusData: any): Promise<Order> {
    const order = await this.getOrderById(id);

    if (statusData.status && statusData.status !== order.status) {
      if (!order.status_history) {
        order.status_history = [];
      }
      order.status_history.push({
        from: order.status,
        to: statusData.status,
        timestamp: new Date().toISOString(),
        source: statusData.source || 'system',
      });
      order.status = statusData.status;
    }

    if (statusData.warning_status) {
      order.warning_status = statusData.warning_status;
    }

    if (statusData.details) {
      order.details = statusData.details;
    }

    const savedOrders = await this.ordersRepository.save(order);
    const savedOrder = Array.isArray(savedOrders)
      ? savedOrders[0]
      : savedOrders;
    if (!savedOrder) {
      throw new Error('订单状态更新失败，未返回有效的订单数据');
    }
    return savedOrder;
  }

  async archiveOrder(id: number): Promise<Order> {
    const order = await this.getOrderById(id);
    order.is_archived = true;

    const savedOrders = await this.ordersRepository.save(order);
    // 安全处理TypeORM可能返回的数组结果
    const savedOrder = Array.isArray(savedOrders)
      ? savedOrders[0]
      : savedOrders;
    if (!savedOrder) {
      throw new Error('订单归档失败，未返回有效的订单数据');
    }
    return savedOrder;
  }

  async restoreOrder(id: number): Promise<Order> {
    const order = await this.getOrderById(id);
    order.is_archived = false;

    const savedOrders = await this.ordersRepository.save(order);
    // 安全处理TypeORM可能返回的数组结果
    const savedOrder = Array.isArray(savedOrders)
      ? savedOrders[0]
      : savedOrders;
    if (!savedOrder) {
      throw new Error('订单恢复失败，未返回有效的订单数据');
    }
    return savedOrder;
  }

  async deleteOrder(id: number): Promise<void> {
    const result = await this.ordersRepository.delete(id);
    if (result.affected === 0) {
      throw new NotFoundException(`Order with ID ${id} not found`);
    }
  }

  async batchDeleteOrders(ids: number[]): Promise<{ success: boolean; message: string; data?: any }> {
    const successIds: number[] = [];
    const failedIds: { id: number; error: string }[] = [];

    for (const id of ids) {
      try {
        const result = await this.ordersRepository.delete(id);
        if (result.affected && result.affected > 0) {
          successIds.push(id);
        } else {
          failedIds.push({ id, error: '订单不存在' });
        }
      } catch (error) {
        failedIds.push({ id, error: error.message || '删除失败' });
      }
    }

    if (failedIds.length > 0) {
      return {
        success: false,
        message: `批量删除完成：成功 ${successIds.length} 个，失败 ${failedIds.length} 个`,
        data: { successIds, failedIds }
      };
    }

    return {
      success: true,
      message: `成功删除 ${successIds.length} 个订单`,
      data: { successIds }
    };
  }

  async batchArchiveOrders(ids: number[]): Promise<{ success: boolean; message: string; data?: any }> {
    const successIds: number[] = [];
    const failedIds: { id: number; error: string }[] = [];

    for (const id of ids) {
      try {
        const result = await this.ordersRepository.update(id, {
          is_archived: true,
          updated_at: new Date()
        });
        if (result.affected && result.affected > 0) {
          successIds.push(id);
        } else {
          failedIds.push({ id, error: '订单不存在' });
        }
      } catch (error) {
        failedIds.push({ id, error: error.message || '归档失败' });
      }
    }

    if (failedIds.length > 0) {
      return {
        success: false,
        message: `批量归档完成：成功 ${successIds.length} 个，失败 ${failedIds.length} 个`,
        data: { successIds, failedIds }
      };
    }

    return {
      success: true,
      message: `成功归档 ${successIds.length} 个订单`,
      data: { successIds }
    };
  }

  async exportOrders(filters?: any): Promise<Order[]> {
    this.logger.log(`exportOrders called with filters: ${JSON.stringify(filters)}`);
    const queryBuilder = this.ordersRepository.createQueryBuilder('order');
    const f = filters || {};

    queryBuilder.where('order.is_archived = :isArchived', {
      isArchived: f.is_archived === 'true' || f.is_archived === true || false,
    });

    if (f.department_key) {
      queryBuilder.andWhere('order.department_key = :departmentKey', {
        departmentKey: f.department_key,
      });
    }

    if (f.status) {
      queryBuilder.andWhere('order.status = :status', { status: f.status });
    }

    if (f.warning_status) {
      queryBuilder.andWhere('order.warning_status = :warningStatus', {
        warningStatus: f.warning_status,
      });
    }

    if (f.processing_status) {
      queryBuilder.andWhere('order.processing_status = :processingStatus', {
        processingStatus: f.processing_status,
      });
    }

    if (f.customer_name && f.customer_name !== 'all') {
      queryBuilder.andWhere('order.customer_name = :customerName', {
        customerName: f.customer_name,
      });
    }

    if (f.carrier && f.carrier !== 'all') {
      queryBuilder.andWhere('order.carrier = :carrier', { carrier: f.carrier });
    }

    if (f.destination && f.destination !== 'all') {
      queryBuilder.andWhere('order.details->"$.destination" = :destination', {
        destination: f.destination,
      });
    }

    if (f.search) {
      queryBuilder.andWhere(
        '(order.order_number LIKE :search OR order.customer_name LIKE :search OR order.details->"$.destination" LIKE :search)',
        { search: `%${f.search}%` },
      );
    }

    if (f.date_filter) {
      const now = new Date();
      let startDate: Date;

      switch (f.date_filter) {
        case 'today':
          startDate = new Date(now.setHours(0, 0, 0, 0));
          break;
        case 'week':
          startDate = new Date(now);
          startDate.setDate(startDate.getDate() - 7);
          break;
        case 'month':
          startDate = new Date(now);
          startDate.setDate(startDate.getDate() - 30);
          break;
        case 'custom':
          startDate = f.start_date ? new Date(f.start_date) : new Date(0);
          if (f.end_date) {
            const customEnd = new Date(f.end_date);
            customEnd.setHours(23, 59, 59, 999);
            queryBuilder.andWhere('order.created_at <= :customEndDate', {
              customEndDate: customEnd,
            });
          }
          break;
        default:
          startDate = new Date(0);
      }

      if (f.date_filter !== 'custom') {
        queryBuilder.andWhere('order.created_at >= :startDate', {
          startDate,
        });
      } else if (f.start_date) {
        queryBuilder.andWhere('order.created_at >= :startDate', {
          startDate: new Date(f.start_date),
        });
      }
    }

    this.logger.log('Executing export query...');
    const orders = await queryBuilder.orderBy('order.id', 'ASC').getMany();
    this.logger.log(`Export query complete, got ${orders.length} orders`);
    return orders;
  }

  async exportSingleOrder(id: number): Promise<Order> {
    const order = await this.ordersRepository.findOne({
      where: { id },
    });

    if (!order) {
      throw new Error('订单不存在');
    }

    return order;
  }

  // ================= 批量导入逻辑（和前端一样） =================

  /**
   * 统一的导入入口，支持批量查询物流信息
   */
  async importOrders(ordersData: any[], user?: any, taskType: TaskType = TaskType.ORDER_IMPORT, preCreatedTaskId?: number): Promise<any> {
    this.logger.log(`=== 开始批量导入订单 ===`);
    this.logger.log(`总订单数: ${ordersData.length}`);

    let taskExecution: TaskExecution | null = null;
    if (preCreatedTaskId) {
      try {
        taskExecution = await this.taskExecutionRepository.findOne({ where: { id: preCreatedTaskId } });
        if (taskExecution) {
          await this.taskExecutionRepository.update(preCreatedTaskId, {
            total_orders: ordersData.length,
            phase: 'initializing',
          });
        }
      } catch (e) {
        this.logger.warn(`获取导入任务记录失败: ${(e as Error).message}`);
      }
    }
    if (!taskExecution) {
      try {
        taskExecution = this.taskExecutionRepository.create({
          task_name: `导入 ${ordersData.length} 个订单`,
          task_type: taskType,
          status: TaskStatus.RUNNING,
          total_orders: ordersData.length,
          progress_percent: 0,
          phase: 'initializing',
          started_at: new Date(),
          triggered_by: user?.username || 'system',
        });
        taskExecution = await this.taskExecutionRepository.save(taskExecution);
      } catch (e) {
        this.logger.warn(`创建导入任务记录失败，继续执行导入: ${(e as Error).message}`);
      }
    }

    const updateProgress = async (percent: number, phase: string, extra?: Partial<TaskExecution>) => {
      if (!taskExecution) return;
      try {
        const updateData: Record<string, any> = {
          progress_percent: percent,
          phase,
        };
        if (extra) {
          if (extra.details && Array.isArray(extra.details.failed_orders_data)) {
            extra.details = {
              ...extra.details,
              failed_orders_data: extra.details.failed_orders_data,
            };
          }
          Object.assign(updateData, extra);
        }
        const queryRunner = this.dataSource.createQueryRunner();
        try {
          await queryRunner.connect();
          await queryRunner.manager
            .createQueryBuilder()
            .update(TaskExecution)
            .set(updateData)
            .where('id = :id', { id: taskExecution.id })
            .execute();
        } finally {
          await queryRunner.release();
        }
      } catch (e) {
        this.logger.warn(`更新导入进度失败: ${(e as Error).message}`);
      }
    };

    const executeImport = async (manager: EntityManager) => {
      const createdOrders: Order[] = [];
      const errors: Array<{ index: number; error: string; data: any }> = [];

      await updateProgress(5, 'grouping');

      // 1. 按快递公司分组订单
      const ordersByCarrier: Record<
        string,
        Array<{ order_number: string; phone: string; orderData: any }>
      > = {};

      for (let i = 0; i < ordersData.length; i++) {
        const orderInfo = ordersData[i];
        const phone = orderInfo.details?.phone
          ? String(orderInfo.details.phone).trim()
          : '';
        let carrier = orderInfo.details?.carrier || orderInfo.carrier || 'auto';

        // 转换快递公司名称为代码
        if (carrier !== 'auto') {
          const carrierInfo =
            this.trackingNumberRecognitionService.getCodeByName(carrier);
          if (carrierInfo) {
            carrier = carrierInfo.carrierCode;
            this.logger.log(
              `转换快递公司名称: ${orderInfo.details?.carrier || orderInfo.carrier} -> ${carrier}`,
            );
          }
        }

        const expressNumber =
          orderInfo.details?.tracking_number ||
          orderInfo.tracking_number ||
          orderInfo.order_number ||
          '';

        if (expressNumber && expressNumber.toString().trim() !== '') {
          if (!ordersByCarrier[carrier]) {
            ordersByCarrier[carrier] = [];
          }

          ordersByCarrier[carrier].push({
            order_number: expressNumber,
            phone,
            orderData: orderInfo,
          });

          this.logger.log(
            `添加订单到分组，快递公司: ${carrier}，快递单号: ${expressNumber}`,
          );
        } else {
          this.logger.warn(`订单缺少有效快递单号，跳过处理:`, orderInfo);
          errors.push({
            index: i,
            error: '订单缺少有效快递单号',
            data: orderInfo,
          });
        }
      }

      this.logger.log(
        `快递公司分组: ${Object.keys(ordersByCarrier).length} 个`,
      );
      this.logger.log(
        `分组详情:`,
        Object.entries(ordersByCarrier).map(
          ([k, v]) => `${k}: ${v.length}个订单`,
        ),
      );

      // 2. 为每个快递公司创建任务并查询物流信息
      let allLogisticsResults: any[] = [];
      const totalTasks = Object.keys(ordersByCarrier).length;
      let completedTasks = 0;

      for (const [carrier, orders] of Object.entries(ordersByCarrier)) {
        try {
          this.logger.log(`=== 开始处理快递公司 ${carrier} 的订单 ===`);
          this.logger.log(`订单数: ${orders.length}`);

          const carrierBaseProgress = 10 + Math.floor((completedTasks / totalTasks) * 60);
          const carrierRange = Math.floor(60 / totalTasks);
          await updateProgress(carrierBaseProgress, 'querying_logistics');

          const kddhList = orders.map((o) => {
            const tail = o.phone.length >= 4 ? o.phone.slice(-4) : '';
            return tail ? `${o.order_number}||${tail}` : o.order_number;
          });

          const kddhsString = kddhList.join(',');

          this.logger.log(
            `订单号和手机号:`,
            orders.map((o) => `${o.order_number}||${o.phone.slice(-4)}`),
          );

          // 创建任务
          const createRes =
            await this.logisticsQueryService.createLogisticsTask({
              kdgs: carrier,
              kddhs: kddhsString,
              zffs: 'jinbi',
              isBackTaskName: 'yes',
            });

          this.logger.log(`创建任务响应:`, createRes);

          if (!createRes.success || createRes.data?.code !== 1) {
            const errorMsg = `为快递公司 ${carrier} 创建任务失败: ${createRes.data?.msg || createRes.message || '未知错误'}`;
            this.logger.error(errorMsg);
            errors.push({
              index: completedTasks,
              error: errorMsg,
              data: { carrier },
            });
            completedTasks++;
            continue;
          }

          const taskName = createRes.data.msg;
          this.logger.log(`创建任务成功，任务名称: ${taskName}`);

          // 轮询进度
          let logisticsResults: any[] = [];
          let retries = 0;
          const maxRetries = 240; // 最多等 40 分钟 (240次 × 10秒 = 2400秒 = 40分钟)
          let taskCompleted = false;
          let lastRequestTime = 0;
          const minRequestInterval = 10000; // 最小请求间隔，单位：毫秒，保持10秒

          while (retries < maxRetries) {
            try {
              const now = Date.now();
              const timeSinceLastRequest = now - lastRequestTime;

              if (timeSinceLastRequest < minRequestInterval) {
                const waitTime = minRequestInterval - timeSinceLastRequest;
                this.logger.log(`距离上次请求时间过短，等待 ${waitTime}ms`);
                await new Promise((resolve) => setTimeout(resolve, waitTime));
              }

              lastRequestTime = Date.now();

              let currentPage = 1;
              let totalPages = 1;
              let requestRejected = false;

              do {
                const selectRes =
                  await this.logisticsQueryService.getLogisticsResult({
                    taskname: taskName,
                    pageno: currentPage,
                  });

                this.logger.log(
                  `轮询第 ${retries} 次，页码 ${currentPage} 响应:`,
                  selectRes,
                );

                const isMsgString = typeof selectRes.data?.msg === 'string';
                const isMessageString = typeof selectRes.message === 'string';
                const isRequestRejected =
                  (isMsgString &&
                    selectRes.data?.msg.includes(
                      '此任务刚刚select过一次，故本次请求被驳回',
                    )) ||
                  (isMessageString &&
                    selectRes.message?.includes(
                      '此任务刚刚select过一次，故本次请求被驳回',
                    ));

                if (isRequestRejected) {
                  this.logger.warn(
                    `请求被驳回，增加重试间隔 (第${retries}次重试)`,
                  );
                  const backoffInterval = Math.min(
                    2000 * Math.pow(2, retries),
                    60000,
                  );
                  this.logger.log(
                    `使用指数退避策略，重试间隔: ${backoffInterval}ms`,
                  );
                  await new Promise((resolve) =>
                    setTimeout(resolve, backoffInterval),
                  );
                  requestRejected = true;
                  break;
                } else if (selectRes.success) {
                  if (selectRes.data?.code === 1) {
                    const { jindu, totalpage, list } = selectRes.data.msg;
                    this.logger.log(
                      `轮询第 ${retries} 次，进度 ${jindu}%，数据条数 ${list?.length || 0}`,
                    );

                    const pollingProgress = carrierBaseProgress + Math.floor((jindu / 100) * carrierRange);
                    await updateProgress(Math.min(pollingProgress, 70), 'querying_logistics');

                    if (list && list.length > 0) {
                      this.logger.log(
                        `获取到物流信息:`,
                        list.map((l) => l.kddh),
                      );
                      const newResults = list.filter(
                        (item: any) =>
                          !logisticsResults.some(
                            (existing: any) => existing.kddh === item.kddh,
                          ),
                      );
                      logisticsResults = [...logisticsResults, ...newResults];
                      this.logger.log(
                        `当前累计物流信息: ${logisticsResults.length}条`,
                      );
                    }

                    totalPages = totalpage || 1;
                    currentPage++;

                    if (jindu === 100 && currentPage > totalPages) {
                      this.logger.log(
                        `任务完成，进度 100%，已查询所有 ${totalPages} 页`,
                      );
                      taskCompleted = true;
                      break;
                    }
                  } else {
                    const errorMsg = `轮询失败: ${selectRes.data?.msg || '未知错误'}`;
                    this.logger.error(errorMsg);
                    errors.push({
                      index: completedTasks,
                      error: errorMsg,
                      data: { carrier, orderNumbers: orders.map(o => o.order_number).join(', ') },
                    });
                  }
                } else {
                  const errorMsg = `轮询请求失败: ${selectRes.message || '网络错误'}`;
                  this.logger.error(errorMsg);
                  errors.push({
                    index: completedTasks,
                    error: errorMsg,
                    data: { carrier, orderNumbers: orders.map(o => o.order_number).join(', ') },
                  });
                }
              } while (currentPage <= totalPages && !requestRejected);

              if (requestRejected) {
                this.logger.log(`请求被驳回，跳过当前轮询迭代`);
                retries++;
                continue;
              }

              if (taskCompleted) {
                this.logger.log(
                  `轮询结束，获取到 ${logisticsResults.length} 条物流信息`,
                );
                break;
              }
            } catch (error) {
              const errorMsg = `轮询查询进度失败: ${(error as Error).message}`;
              this.logger.error(errorMsg);
              errors.push({
                index: completedTasks,
                error: errorMsg,
                data: { carrier, orderNumbers: orders.map(o => o.order_number).join(', ') },
              });
            }
            retries++;
          }

          if (logisticsResults.length > 0) {
            this.logger.log(
              `为快递公司 ${carrier} 获取到 ${logisticsResults.length} 条物流信息`,
            );
            const newResults = logisticsResults.filter(
              (item: any) =>
                !allLogisticsResults.some(
                  (existing: any) => existing.kddh === item.kddh,
                ),
            );
            allLogisticsResults = [...allLogisticsResults, ...newResults];
            this.logger.log(`当前总物流信息: ${allLogisticsResults.length}条`);
          } else {
            const errorMsg = `为快递公司 ${carrier} 未获取到物流信息`;
            this.logger.error(errorMsg);
            errors.push({
              index: completedTasks,
              error: errorMsg,
              data: { carrier, orderNumbers: orders.map(o => o.order_number).join(', ') },
            });
          }
        } catch (error) {
          const errorMsg = `处理快递公司 ${carrier} 的订单失败: ${(error as Error).message}`;
          this.logger.error(errorMsg);
          errors.push({
            index: completedTasks,
            error: errorMsg,
            data: { carrier, orderNumbers: orders.map(o => o.order_number).join(', ') },
          });
        } finally {
          completedTasks++;
          this.logger.log(`=== 完成处理快递公司 ${carrier} 的订单 ===`);
        }
      }

      this.logger.log(`=== 批量导入订单处理完成 ===`);
      this.logger.log(`总订单数: ${ordersData.length}`);
      this.logger.log(`获取到物流信息的订单数: ${allLogisticsResults.length}`);
      this.logger.log(
        `错误信息:`,
        errors.map((e) => e.error),
      );

      if (allLogisticsResults.length === 0) {
        const errorMsg = `未获取到任何物流信息，请检查订单数据是否正确。错误详情: ${errors.map((e) => e.error).join('; ')}`;
        this.logger.error(errorMsg);
        throw new Error(errorMsg);
      }

      // 3. 合并数据并入库
      this.logger.log('=== 开始匹配物流信息到订单 ===');
      this.logger.log(`总订单数: ${ordersData.length}`);
      this.logger.log(`总物流信息数: ${allLogisticsResults.length}`);

      await updateProgress(75, 'matching_orders');

      const ordersToSave: any[] = [];

      for (const orderInfo of ordersData) {
        const expressNumber =
          orderInfo.details?.tracking_number ||
          orderInfo.tracking_number ||
          orderInfo.order_number ||
          '';

        const logInfo = allLogisticsResults.find((l: any) => {
          if (!l.kddh) return false;

          const logisticsKddh = String(l.kddh).trim();
          const orderExpressNumber = String(expressNumber).trim();
          const orderNumber = String(orderInfo.order_number).trim();

          if (logisticsKddh === orderExpressNumber) {
            this.logger.log(
              `✅ 订单 ${orderInfo.order_number} 通过快递单号匹配成功: ${orderExpressNumber}`,
            );
            return true;
          }

          if (logisticsKddh.includes('||')) {
            const parts = logisticsKddh.split('||');
            const trackingNumber = parts[0].trim();
            if (trackingNumber === orderExpressNumber) {
              this.logger.log(
                `✅ 订单 ${orderInfo.order_number} 通过快递单号(带手机尾号)匹配成功: ${trackingNumber}`,
              );
              return true;
            }
          }

          if (logisticsKddh === orderNumber) {
            this.logger.log(
              `✅ 订单 ${orderInfo.order_number} 通过订单号匹配成功: ${orderNumber}`,
            );
            return true;
          }

          if (logisticsKddh.includes('||')) {
            const parts = logisticsKddh.split('||');
            const trackingNumber = parts[0].trim();
            if (trackingNumber === orderNumber) {
              this.logger.log(
                `✅ 订单 ${orderInfo.order_number} 通过订单号(带手机尾号)匹配成功: ${trackingNumber}`,
              );
              return true;
            }
          }

          if (logisticsKddh.includes(orderExpressNumber)) {
            this.logger.log(
              `✅ 订单 ${orderInfo.order_number} 通过快递单号包含匹配成功: ${orderExpressNumber} 在 ${logisticsKddh} 中`,
            );
            return true;
          }

          if (logisticsKddh.includes(orderNumber)) {
            this.logger.log(
              `✅ 订单 ${orderInfo.order_number} 通过订单号包含匹配成功: ${orderNumber} 在 ${logisticsKddh} 中`,
            );
            return true;
          }

          return false;
        });

        if (logInfo) {
          this.logger.log(
            `✅ 订单 ${orderInfo.order_number} 匹配到物流信息，状态: ${logInfo.wuliuzhuangtai}`,
          );
        } else {
          this.logger.log(`❌ 订单 ${orderInfo.order_number} 未匹配到物流信息`);
        }

        const phone = orderInfo.details?.phone
          ? String(orderInfo.details.phone).trim()
          : '';
        const recipient = orderInfo.details?.recipient
          ? String(orderInfo.details.recipient).trim()
          : '';

        let customerName = orderInfo.customer_name || recipient || '';
        if (!customerName || customerName.length < 2) {
          customerName = '未知';
        }

        const baseOrder = {
          order_number: orderInfo.order_number,
          customer_name: customerName,
          department_key: orderInfo.department_key || 'DEFAULT',
          carrier: orderInfo.details?.carrier || orderInfo.carrier || '',
          carrier_code:
            orderInfo.details?.carrier_code || orderInfo.carrier_code || '',
          receiverPhone: phone,
        };

        const timeline: Array<{
          timestamp: string;
          description: string;
          location: string;
        }> = [];
        let isDelivered = false;

        if (logInfo && logInfo.xiangxiwuliu) {
          try {
            const trackingNodes = this.logisticsUtilService.parseTrackingDetails(logInfo.xiangxiwuliu);
            timeline.push(...trackingNodes);
            this.logger.log(`订单 ${orderInfo.order_number} 解析到 ${timeline.length} 条物流轨迹`);
          } catch (error) {
            this.logger.error(`订单 ${orderInfo.order_number} 解析物流轨迹失败:`, error);
            timeline.push({
              timestamp: new Date().toISOString(),
              description: '物流轨迹解析失败',
              location: '',
            });
          }
        }

        let status = OrderStatus.PENDING;
        let warningStatus = WarningStatus.NONE;
        if (logInfo) {
          // ✅ 只保留第三方物流公司返回的物流状态识别逻辑
          // 注释掉所有复杂的识别字段，只使用 wuliuzhuangtai 字段
          status =
            logInfo.wuliuzhuangtai.includes('代收') ||
            logInfo.wuliuzhuangtai.includes('送达代收点')
              ? OrderStatus.AGENT_PICKUP
              : logInfo.wuliuzhuangtai.includes('签收') ||
                logInfo.wuliuzhuangtai.includes('簽收') ||
                logInfo.wuliuzhuangtai.includes('妥投') ||
                logInfo.wuliuzhuangtai.includes('完成取件') ||
                logInfo.wuliuzhuangtai.includes('收件人已取走邮件') ||
                logInfo.wuliuzhuangtai.includes('已完成配送') ||
                logInfo.wuliuzhuangtai.includes('客户已取件') ||
                logInfo.wuliuzhuangtai.includes('由收件人领取') ||
                logInfo.wuliuzhuangtai.includes('signed') ||
                logInfo.wuliuzhuangtai.includes('delivered') ||
                logInfo.wuliuzhuangtai.includes('邮件已取走') ||
                logInfo.wuliuzhuangtai.includes('已由客户自提') ||
                logInfo.wuliuzhuangtai.includes('自提已接收') ||
                logInfo.wuliuzhuangtai.includes('被签收') ||
                logInfo.wuliuzhuangtai.includes('包裹已送货上门') ||
                logInfo.wuliuzhuangtai.includes('已确认收货') ||
                logInfo.wuliuzhuangtai.includes('全部快件派送完成') ||
                logInfo.wuliuzhuangtai.includes('收件人为') ||
                logInfo.wuliuzhuangtai.includes('签收人在') ||
                logInfo.wuliuzhuangtai.includes('取出') ||
                logInfo.wuliuzhuangtai.includes('包裹已从代收点取出') ||
                logInfo.wuliuzhuangtai.includes('包裹已送至')
                  ? OrderStatus.DELIVERED
                  : logInfo.wuliuzhuangtai.includes('退回')
                ? OrderStatus.RETURNED
                : logInfo.wuliuzhuangtai.includes('异常') ||
                    logInfo.wuliuzhuangtai.includes('问题') ||
                    logInfo.wuliuzhuangtai.includes('失败') ||
                    logInfo.wuliuzhuangtai.includes('派送不成功') ||
                    logInfo.wuliuzhuangtai.includes('未妥投') ||
                    logInfo.wuliuzhuangtai.includes('反签收') ||
                    logInfo.wuliuzhuangtai.includes('拒签') ||
                    logInfo.wuliuzhuangtai.includes('退件') ||
                    logInfo.wuliuzhuangtai.includes('无法') ||
                    logInfo.wuliuzhuangtai.includes('未通过') ||
                    logInfo.wuliuzhuangtai.includes('异常件') ||
                    logInfo.wuliuzhuangtai.includes('拒收') ||
                    logInfo.wuliuzhuangtai.includes('待进一步处理') ||
                    logInfo.wuliuzhuangtai.includes('问题件') ||
                    logInfo.wuliuzhuangtai.includes('转寄更改单') ||
                    logInfo.wuliuzhuangtai.includes('退货') ||
                    logInfo.wuliuzhuangtai.includes('无法正常派送') ||
                    logInfo.wuliuzhuangtai.includes('客户已取消寄件') ||
                    logInfo.wuliuzhuangtai.includes('您的快件取消成功')
                  ? OrderStatus.EXCEPTION
                  : logInfo.wuliuzhuangtai.includes('运输')
                    ? OrderStatus.IN_TRANSIT
                    : logInfo.wuliuzhuangtai.includes('无物流')
                      ? OrderStatus.PENDING
                      : OrderStatus.PENDING;

          // ❌ 注释掉代收识别逻辑
          // const isAgentPickup =
          //   logInfo.wuliuzhuangtai.includes('代收') ||
          //   logInfo.wuliuzhuangtai.includes('代签') ||
          //   logInfo.wuliuzhuangtai.includes('驿站') ||
          //   logInfo.wuliuzhuangtai.includes('代理') ||
          //   logInfo.wuliuzhuangtai.includes('丰巢') ||
          //   logInfo.wuliuzhuangtai.includes('自提柜') ||
          //   logInfo.wuliuzhuangtai.includes('自提点') ||
          //   logInfo.wuliuzhuangtai.includes('快递柜') ||
          //   logInfo.wuliuzhuangtai.includes('入柜') ||
          //   logInfo.wuliuzhuangtai.includes('百世邻里') ||
          //   logInfo.wuliuzhuangtai.includes('快递超市') ||
          //   logInfo.wuliuzhuangtai.includes('熊猫快收') ||
          //   logInfo.wuliuzhuangtai.includes('腾云小站') ||
          //   logInfo.wuliuzhuangtai.includes('速递易') ||
          //   logInfo.wuliuzhuangtai.includes('百世快递店') ||
          //   logInfo.wuliuzhuangtai.includes('您的快件已存放在【') ||
          //   logInfo.wuliuzhuangtai.includes('取货码') ||
          //   logInfo.wuliuzhuangtai.includes('小栈') ||
          //   logInfo.wuliuzhuangtai.includes('溪鸟') ||
          //   logInfo.wuliuzhuangtai.includes('递驿优') ||
          //   logInfo.wuliuzhuangtai.includes('易收发') ||
          //   logInfo.wuliuzhuangtai.includes('邻里驿站') ||
          //   logInfo.wuliuzhuangtai.includes('小兵驿站') ||
          //   logInfo.wuliuzhuangtai.includes('乐收') ||
          //   logInfo.wuliuzhuangtai.includes('近邻宝') ||
          //   logInfo.wuliuzhuangtai.includes('和驿') ||
          //   logInfo.wuliuzhuangtai.includes('兔喜柜') ||
          //   logInfo.wuliuzhuangtai.includes('喵站') ||
          //   logInfo.wuliuzhuangtai.includes('蜂站') ||
          //   logInfo.wuliuzhuangtai.includes('投递到') ||
          //   logInfo.wuliuzhuangtai.includes('已暂存至');
          // if (isAgentPickup) {
          //   warningStatus = WarningStatus.AGENT_PICKUP;
          // }
        }

        const orderToSave = {
          ...baseOrder,
          status: status,
          warning_status: warningStatus,
          details: {
            order_date: orderInfo.details?.order_date || '',
            destination: orderInfo.details?.destination || '',
            planned_ship_date: orderInfo.details?.planned_ship_date || '',
            carrier: orderInfo.details?.carrier || orderInfo.carrier || '',
            carrier_code:
              orderInfo.details?.carrier_code || orderInfo.carrier_code || '',
            product_info: orderInfo.details?.product_info || '',
            phone: orderInfo.details?.phone || phone,
            note: orderInfo.details?.note || '',
            timeline: timeline,
            tracking_number:
              orderInfo.details?.tracking_number ||
              orderInfo.tracking_number ||
              expressNumber,
            recipient: recipient,
            application_number:
              orderInfo.details?.application_number ||
              orderInfo.application_number ||
              '',
            internal_order_number:
              orderInfo.details?.internal_order_number ||
              orderInfo.internal_order_number ||
              '',
            created_by: 'system',
            tracking: logInfo?.xiangxiwuliu || '',
            trackingInfo: logInfo
              ? {
                  status: logInfo.wuliuzhuangtai,
                  latestTime: logInfo.zuixinshijian,
                  latestInfo: logInfo.zuihouwuliu,
                  origin: logInfo.wwlyuan,
                  steps: logInfo.xiangxiwuliu,
                  lastTrackingUpdate: new Date().toISOString(),
                  trackingTruncated: logInfo.xiangxiwuliu === '//太长省略//',
                }
              : undefined,
          },
        };

        ordersToSave.push(orderToSave);
      }

      // 4. 预先检查数据库中已存在的订单
      this.logger.log('=== 开始预先检查重复订单 ===');
      this.logger.log(`待检查订单数: ${ordersToSave.length}`);

      const orderNumbers = ordersToSave.map((o) => o.order_number);
      this.logger.log(`待检查的订单号:`, orderNumbers);

      const existingOrders = await manager
        .createQueryBuilder(Order, 'order')
        .select('order.order_number')
        .where('order.order_number IN (:...orderNumbers)', { orderNumbers })
        .getMany();

      const existingOrderNumbers = new Set<string>(
        existingOrders.map((o) => o.order_number),
      );
      this.logger.log(
        `数据库中已存在的订单数: ${existingOrderNumbers.size}`,
      );
      this.logger.log(`已存在的订单号:`, Array.from(existingOrderNumbers));

      const newOrders = ordersToSave.filter(
        (o) => !existingOrderNumbers.has(o.order_number),
      );
      this.logger.log(`待创建的新订单数: ${newOrders.length}`);

      const skippedOrders = ordersToSave.filter((o) =>
        existingOrderNumbers.has(o.order_number),
      );
      this.logger.log(`跳过的重复订单数: ${skippedOrders.length}`);
      skippedOrders.forEach((o) => {
        this.logger.log(`跳过重复订单: ${o.order_number}`);
        errors.push({
          index: ordersToSave.indexOf(o),
          error: `订单 ${o.order_number} 已存在，跳过`,
          data: o,
        });
      });

      // 5. 批量保存订单
      this.logger.log('=== 开始批量保存订单 ===');
      this.logger.log(`待保存订单数: ${newOrders.length}`);

      await updateProgress(85, 'saving_orders');

      const createdOrderNumbers = new Set<string>();

      for (const orderToSave of newOrders) {
        try {
          const finalOrderNumber = orderToSave.order_number;

          if (createdOrderNumbers.has(finalOrderNumber)) {
            this.logger.log(`订单 ${finalOrderNumber} 已在当前批次中创建，跳过`);
            continue;
          }

          const newOrder = manager.create(Order, {
            order_number: finalOrderNumber,
            customer_name: orderToSave.customer_name,
            department_key: orderToSave.department_key,
            status: orderToSave.status,
            warning_status: orderToSave.warning_status,
            details: orderToSave.details,
            carrier_code: orderToSave.carrier_code,
            carrier: orderToSave.carrier,
          });

          const savedOrder = await manager.save(newOrder);
          createdOrders.push(savedOrder);
          createdOrderNumbers.add(finalOrderNumber);

          if (createdOrders.length % 10 === 0 || createdOrders.length === newOrders.length) {
            const saveProgress = 85 + Math.floor((createdOrders.length / newOrders.length) * 14);
            await updateProgress(Math.min(saveProgress, 99), 'saving_orders', {
              success_orders: createdOrders.length,
            });
          }

          this.logger.log(`订单 ${finalOrderNumber} 创建成功`);

          await new Promise((resolve) => setTimeout(resolve, 1000));
        } catch (error) {
          const errorMessage = (error as Error).message;
          this.logger.error(`保存订单失败:`, error);

          if (errorMessage.includes('Duplicate entry') || errorMessage.includes('Duplicate')) {
            const finalOrderNumber = orderToSave.order_number;
            existingOrderNumbers.add(finalOrderNumber);
            this.logger.log(`订单 ${finalOrderNumber} 已存在（数据库约束），跳过`);
          } else {
            errors.push({
              index: createdOrders.length,
              error: `保存订单失败: ${errorMessage}`,
              data: orderToSave,
            });
          }
        }
      }

      this.logger.log(`=== 批量导入完成 ===`);
      this.logger.log(`成功创建订单数: ${createdOrders.length}`);
      this.logger.log(`错误数: ${errors.length}`);

      const failedOrdersData = errors.map(e => ({
        rowNumber: e.index + 2,
        originalData: e.data,
        errorMessage: e.error,
      }));

      await updateProgress(100, 'completed', {
        status: TaskStatus.SUCCESS,
        success_orders: createdOrders.length,
        failed_orders: errors.length,
        skipped_orders: skippedOrders.length,
        completed_at: new Date(),
        duration_seconds: Math.floor((Date.now() - (taskExecution?.started_at?.getTime() || Date.now())) / 1000),
        details: {
          failed_orders_data: failedOrdersData,
        },
      });

      if (errors.length > 0 && taskExecution) {
        try {
          await this.failedExportService.createRecordsFromTask(
            taskExecution.id,
            taskExecution.task_name,
            errors.map(e => ({
              order_number: e.data?.order_number || '',
              customer_name: e.data?.customer_name || '',
              error_reason: e.error || 'Unknown error',
              original_data: e.data,
            })),
            user?.username || 'system',
          );
          this.logger.log(`已保存 ${errors.length} 条失败订单到导出失败记录表`);
        } catch (exportError) {
          this.logger.error(`保存失败订单到导出失败记录表失败: ${(exportError as Error).message}`);
        }
      }

      this.operationLogsService.createLog({
        username: user?.username || 'system',
        operation_type: 'IMPORT',
        target_type: 'ORDER',
        target_id: 'batch_import',
        details: {
          url: '/api/public/orders/import/file',
          method: 'POST',
          description: `批量导入完成，成功 ${createdOrders.length} 个订单，失败 ${errors.length} 个，跳过 ${skippedOrders.length} 个`,
          import_count: createdOrders.length,
          failed_count: errors.length,
          skipped_count: skippedOrders.length,
          task_id: taskExecution?.id,
          source: 'ASYNC_TASK',
        },
      }).catch((e) => this.logger.warn(`记录导入完成日志失败: ${(e as Error).message}`));

      return {
        successCount: createdOrders.length,
        errorCount: errors.length,
        errors,
        createdOrders,
        taskId: taskExecution?.id,
      };
    };

    if (
      this.ordersRepository.manager &&
      typeof this.ordersRepository.manager.transaction === 'function'
    ) {
      return await this.ordersRepository.manager.transaction(executeImport);
    } else {
      return executeImport(this.ordersRepository.manager);
    }
  }

  // ================= 文件导入逻辑 =================

  /**
   * 快递公司名称到代码的映射
   */
  private readonly CARRIER_NAME_TO_CODE: Record<string, string> = {
    顺丰速运: 'shunfeng',
    圆通速递: 'yuantong',
    京东物流: 'jd',
    跨越速运: 'kuayue',
    中通快递: 'zhongtong',
  };

  /**
   * 从文件导入订单
   */
  async importFromFile(file: any, user?: any, preCreatedTaskId?: number): Promise<any> {
    const isCSV = file.originalname.toLowerCase().endsWith('.csv');
    let rawData: any[] = [];

    try {
      if (isCSV) {
        this.logger.log('开始解析CSV文件...');
        const csvString = file.buffer.toString('utf-8');
        const parsed = Papa.parse(csvString, {
          header: true,
          skipEmptyLines: true,
        });
        if (parsed.errors.length > 0) {
          throw new Error('CSV解析失败: ' + parsed.errors[0].message);
        }
        rawData = parsed.data;
        this.logger.log(`CSV解析完成，共${rawData.length}条记录`);
      } else {
        this.logger.log('开始解析Excel文件...');
        const workbook = XLSX.read(file.buffer, { type: 'buffer' });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1 });

        const headers = jsonData[0] as string[];
        this.logger.log(`Excel表头: ${headers.join(', ')}`);

        rawData = jsonData.slice(1).map((row: any[]) => {
          const rowObj: Record<string, any> = {};
          headers.forEach((header, index) => {
            const normalizedHeader = String(header)
              .trim()
              .replace(/\s+/g, '')
              .toLowerCase();
            rowObj[normalizedHeader] = row[index];

            const normalizedKey = (key: string) =>
              key.replace(/\s+/g, '').toLowerCase();

            if (
              normalizedHeader.includes('客户') &&
              normalizedHeader.includes('项目')
            ) {
              rowObj[normalizedKey('客户/项目')] = row[index];
            } else if (
              normalizedHeader.includes('申请单号') ||
              normalizedHeader.includes('外部订单号')
            ) {
              rowObj[normalizedKey('申请单号/外部订单号')] = row[index];
            } else if (normalizedHeader.includes('收货地址')) {
              rowObj[normalizedKey('收货地址')] = row[index];
            } else if (
              normalizedHeader.includes('收货人电话') ||
              normalizedHeader.includes('电话')
            ) {
              rowObj[normalizedKey('收货人电话')] = row[index];
            } else if (
              normalizedHeader.includes('收货人') &&
              !normalizedHeader.includes('电话')
            ) {
              rowObj[normalizedKey('收货人')] = row[index];
            } else if (normalizedHeader.includes('物料名称')) {
              rowObj[normalizedKey('物料名称')] = row[index];
            } else if (normalizedHeader.includes('订单号')) {
              rowObj[normalizedKey('订单号')] = row[index];
            } else if (normalizedHeader.includes('快递公司')) {
              rowObj[normalizedKey('快递公司')] = row[index];
            } else if (normalizedHeader.includes('快递单号')) {
              rowObj[normalizedKey('快递单号')] = row[index];
            } else if (normalizedHeader.includes('下单日期')) {
              rowObj[normalizedKey('下单日期')] = row[index];
            } else if (
              normalizedHeader.includes('计划发货日') ||
              normalizedHeader.includes('计划发货日期')
            ) {
              rowObj[normalizedKey('计划发货日')] = row[index];
            }
          });
          return rowObj;
        });
        this.logger.log(`Excel解析完成，共${rawData.length}条记录`);
      }

      const { validOrders, errors } = this.validateAndTransformRawData(rawData);
      this.logger.log(
        `数据验证完成，有效订单${validOrders.length}条，错误${errors.length}条`,
      );

      const importResult = await this.importOrders(validOrders, user, TaskType.FILE_IMPORT, preCreatedTaskId);

      return {
        ...importResult,
        parseErrors: errors,
      };
    } catch (error) {
      this.logger.error('文件处理失败:', error);
      throw new Error(`文件处理失败: ${(error as Error).message}`);
    }
  }

  /**
   * 验证和转换原始数据
   */
  private validateAndTransformRawData(rawData: any[]) {
    const validOrders: any[] = [];
    const errors: Array<{ row: number; message: string }> = [];
    const existingTrackingNumbers = new Set<string>();

    rawData.forEach((row, index) => {
      const rowNumber = index + 2;

      const getField = (fieldName: string) => {
        const normalizedField = fieldName.replace(/\s+/g, '').toLowerCase();

        // 首先尝试精确匹配
        if (row[normalizedField]) {
          return row[normalizedField];
        }

        // 尝试模糊匹配 - 查找包含关键字段的键
        const keys = Object.keys(row);
        for (const key of keys) {
          const normalizedKey = key.replace(/\s+/g, '').toLowerCase();
          // 如果字段名包含关键字段，或者关键字段包含字段名
          if (
            normalizedKey.includes(normalizedField) ||
            normalizedField.includes(normalizedKey)
          ) {
            const value = row[key];
            // 如果找到值，记录调试信息
            if (value !== undefined && value !== null && value !== '') {
              this.logger.debug(
                `字段匹配: "${fieldName}" -> "${key}" = "${value}"`,
              );
            }
            return value;
          }
        }

        return row[fieldName];
      };

      const customerName = String(getField('客户/项目') || '').trim();
      const trackingNumber = String(getField('快递单号') || '').trim();
      const carrierName = String(getField('快递公司') || '').trim();
      const recipient = String(getField('收货人') || '').trim();
      const phone = String(getField('收货人电话') || '').trim();
      const destination = String(getField('收货地址') || '').trim();
      const productInfo = String(getField('物料名称') || '').trim();
      const internalOrderNumber = String(getField('订单号') || '').trim();
      const applicationNumber = String(
        getField('申请单号/外部订单号') || '',
      ).trim();
      const note = getField('备注')
        ? String(getField('备注')).trim()
        : undefined;

      if (!customerName) {
        errors.push({ row: rowNumber, message: '客户/项目不能为空' });
        return;
      }

      if (!recipient) {
        errors.push({ row: rowNumber, message: '收货人不能为空' });
        return;
      }

      if (!phone) {
        errors.push({ row: rowNumber, message: '收货人电话不能为空' });
        return;
      }

      if (!destination) {
        errors.push({ row: rowNumber, message: '收货地址不能为空' });
        return;
      }

      if (!productInfo) {
        errors.push({ row: rowNumber, message: '物料名称不能为空' });
        return;
      }

      if (!internalOrderNumber) {
        errors.push({ row: rowNumber, message: '订单号不能为空' });
        return;
      }

      if (!carrierName) {
        errors.push({ row: rowNumber, message: '快递公司不能为空' });
        return;
      }

      if (!trackingNumber) {
        errors.push({ row: rowNumber, message: '快递单号不能为空' });
        return;
      }

      if (existingTrackingNumbers.has(trackingNumber)) {
        this.logger.log(
          `跳过重复快递单号: ${trackingNumber} (第${rowNumber}行)`,
        );
        return;
      }

      // 使用trackingNumberRecognitionService获取快递公司代码
      const carrierInfo = this.trackingNumberRecognitionService.getCodeByName(carrierName);
      const carrierCode = carrierInfo ? carrierInfo.carrierCode : '';

      if (carrierCode === 'zhongtong' && !/^\d+$/.test(trackingNumber)) {
        errors.push({
          row: rowNumber,
          message: '中通快递单号必须是纯数字格式',
        });
        return;
      }

      if (!carrierCode) {
        errors.push({
          row: rowNumber,
          message: `无法识别快递公司: ${carrierName}`,
        });
        return;
      }

      const currentDate = new Date().toISOString();

      const getDateField = (fieldName: string) => {
        const dateValue = getField(fieldName);
        if (dateValue) {
          const dateStr = String(dateValue).trim();
          if (dateStr) {
            try {
              if (!isNaN(Number(dateStr))) {
                const excelDate = Number(dateStr);
                const date = new Date((excelDate - 25569) * 86400 * 1000);
                return date.toISOString();
              } else {
                const date = new Date(dateStr);
                if (!isNaN(date.getTime())) {
                  return date.toISOString();
                }
              }
            } catch (e) {}
          }
        }
        return currentDate;
      };

      const orderDate = getDateField('下单日期');
      const plannedShipDate = getDateField('计划发货日') || orderDate;

      validOrders.push({
        customer_name: customerName,
        department_key: 'DEFAULT',
        order_number: trackingNumber,
        status: OrderStatus.PENDING,
        warning_status: WarningStatus.NONE,
        details: {
          order_date: orderDate,
          destination: destination,
          planned_ship_date: plannedShipDate,
          carrier: carrierName,
          carrier_code: carrierCode,
          product_info: productInfo,
          note: note,
          phone: phone,
          recipient: recipient,
          application_number: applicationNumber,
          tracking_number: trackingNumber,
          internal_order_number: internalOrderNumber,
          timeline: [],
          created_by: 'system',
        },
      });

      existingTrackingNumbers.add(trackingNumber);
    });

    return { validOrders, errors };
  }

  async addRemark(id: number, content: string, operator: string): Promise<Order> {
    const order = await this.getOrderById(id);
    
    if (!order.remarks) {
      order.remarks = [];
    }
    
    const newRemark = {
      id: uuidv4(),
      content,
      operator,
      createdAt: new Date().toISOString(),
    };
    
    order.remarks.push(newRemark);
    order.processing_status = ProcessingStatus.PROCESSED; // 自动更新为已处理状态
    
    const savedOrders = await this.ordersRepository.save(order);
    const savedOrder = Array.isArray(savedOrders) ? savedOrders[0] : savedOrders;
    
    // 记录操作日志
    await this.operationLogsService.createLog({
      operator,
      operation_type: 'add_remark',
      target_type: 'order',
      target_id: id,
      details: {
        remark_content: content,
        processing_status: 'processed',
      },
    });
    
    return savedOrder;
  }

  async getRemarks(id: number): Promise<any[]> {
    const order = await this.getOrderById(id);
    return order.remarks || [];
  }

  async updateRemark(id: number, remarkId: string, content: string, operator: string): Promise<Order> {
    const order = await this.getOrderById(id);
    
    if (!order.remarks) {
      order.remarks = [];
    }
    
    const remarkIndex = order.remarks.findIndex(r => r.id === remarkId);
    if (remarkIndex === -1) {
      throw new NotFoundException(`备注不存在`);
    }
    
    order.remarks[remarkIndex] = {
      ...order.remarks[remarkIndex],
      content,
      updatedAt: new Date().toISOString(),
    };
    
    const savedOrders = await this.ordersRepository.save(order);
    const savedOrder = Array.isArray(savedOrders) ? savedOrders[0] : savedOrders;
    
    // 记录操作日志
    await this.operationLogsService.createLog({
      operator,
      operation_type: 'update_remark',
      target_type: 'order',
      target_id: id,
      details: {
        remark_id: remarkId,
        remark_content: content,
      },
    });
    
    return savedOrder;
  }

  async deleteRemark(id: number, remarkId: string): Promise<Order> {
    const order = await this.getOrderById(id);
    
    if (!order.remarks) {
      order.remarks = [];
    }
    
    const originalRemarksCount = order.remarks.length;
    order.remarks = order.remarks.filter(r => r.id !== remarkId);
    
    // 如果没有备注了，更新为未处理状态
    if (order.remarks.length === 0) {
      order.processing_status = ProcessingStatus.UNPROCESSED;
    }
    
    const savedOrders = await this.ordersRepository.save(order);
    const savedOrder = Array.isArray(savedOrders) ? savedOrders[0] : savedOrders;
    
    // 记录操作日志
    await this.operationLogsService.createLog({
      operator: 'system',
      operation_type: 'delete_remark',
      target_type: 'order',
      target_id: id,
      details: {
        remark_id: remarkId,
        processing_status: order.remarks.length === 0 ? 'unprocessed' : order.processing_status,
      },
    });
    
    return savedOrder;
  }

  async getCustomersWithPendingCount() {
    const result = await this.ordersRepository
      .createQueryBuilder('order')
      .select('order.customer_name as customer_name, COUNT(*) as pending_count')
      .where('order.status = :status', { status: OrderStatus.PENDING })
      .andWhere('order.is_archived = :archived', { archived: false })
      .groupBy('order.customer_name')
      .orderBy('pending_count', 'DESC')
      .getRawMany();

    return result;
  }

  async getFailedImportOrders(taskId: number): Promise<any> {
    console.log(`[DEBUG] getFailedImportOrders called with taskId: ${taskId}, type: ${typeof taskId}, isNaN: ${isNaN(taskId)}`);

    if (!taskId || isNaN(taskId) || taskId <= 0) {
      throw new Error(`Invalid taskId: ${taskId}`);
    }

    const taskExecution = await this.taskExecutionRepository.findOne({
      where: { id: taskId },
    });

    if (!taskExecution) {
      throw new NotFoundException(`Task with ID ${taskId} not found`);
    }

    const failedOrdersData = taskExecution.details?.failed_orders_data || [];
    const taskInfo = {
      taskId: taskExecution.id,
      taskName: taskExecution.task_name,
      status: taskExecution.status,
      totalOrders: taskExecution.total_orders,
      successOrders: taskExecution.success_orders,
      failedOrders: taskExecution.failed_orders,
      completedAt: taskExecution.completed_at,
      triggeredBy: taskExecution.triggered_by,
    };

    return {
      task: taskInfo,
      failedOrders: failedOrdersData,
    };
  }
}
