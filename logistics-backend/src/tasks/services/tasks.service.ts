import { Injectable, Logger, forwardRef, Inject } from '@nestjs/common';
import { Cron, SchedulerRegistry } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { OrdersService } from '../../orders/services/orders.service';
import { LogisticsUtilService } from '../../logistics-proxy/utils/logistics-util.service';
import { TrackingNumberRecognitionService } from '../../logistics-proxy/services/tracking-number-recognition.service';
import { OrderStatus } from '../../orders/entities/order.entity';
import { TaskExecution, TaskStatus } from '../entities/task-execution.entity';
import { CronJob, CronTime } from 'cron';
import { DistributedLockService } from '../../common/services/distributed-lock.service';
import { LogisticsQueryService } from '../../logistics-proxy/services/logistics-query.service';
import { OperationLogsService } from '../../operation-logs/services/operation-logs.service';
import {
  OperationType,
  TargetType,
} from '../../operation-logs/entities/operation-log.entity';

@Injectable()
export class TasksService {
  private readonly logger = new Logger(TasksService.name);
  private taskName: string = 'logistics-daily-refresh';

  constructor(
    @InjectRepository(TaskExecution)
    private readonly taskExecutionRepository: Repository<TaskExecution>,
    @Inject(forwardRef(() => OrdersService))
    private readonly ordersService: OrdersService,
    private readonly httpService: HttpService,
    private readonly logisticsUtilService: LogisticsUtilService,
    private readonly trackingNumberRecognitionService: TrackingNumberRecognitionService,
    private readonly schedulerRegistry: SchedulerRegistry,
    private readonly distributedLockService: DistributedLockService,
    @Inject(forwardRef(() => LogisticsQueryService))
    private readonly logisticsQueryService: LogisticsQueryService,
    private readonly operationLogsService: OperationLogsService,
  ) {}

  onModuleInit() {
    this.logger.log('任务模块初始化完成');

    // 检查定时任务是否正确注册
    try {
      const job = this.schedulerRegistry.getCronJob('logistics-daily-refresh');
      if (job) {
        this.logger.log(
          `定时任务已注册，下次执行时间: ${job.nextDate().toISO()}`,
        );
      } else {
        this.logger.warn('定时任务未找到');
      }
    } catch (error) {
      this.logger.error('检查定时任务状态时出错:', error.message);
    }
  }

  @Cron('0 6 * * *', {
    name: 'logistics-daily-refresh',
    timeZone: 'Asia/Shanghai',
  })
  async handleDailyLogisticsRefresh() {
    this.logger.log('开始执行每日物流信息刷新任务...');

    const lockKey = 'logistics-daily-refresh';
    const acquired = await this.distributedLockService.acquireLock(
      lockKey,
      600000,
    ); // 10分钟

    if (!acquired) {
      this.logger.warn('无法获取分布式锁，跳过本次任务执行');
      return;
    }

    const startTime = Date.now();
    const allErrors: string[] = [];

    try {
      const result = await this.executeLogisticsRefresh(allErrors);

      const truncatedResult = await this.refreshTruncatedTrackingOrders(allErrors);

      const duration = Math.floor((Date.now() - startTime) / 1000);
      this.logger.log(
        `物流信息更新完成，耗时: ${duration}秒，成功: ${result.successCount + truncatedResult.successCount}，失败: ${result.failedCount + truncatedResult.failedCount}`,
      );
      if (allErrors.length > 0) {
        this.logger.log(`错误信息:`, allErrors);
      }

      await this.operationLogsService.createLog({
        user_id: null,
        username: 'system',
        operation_type: OperationType.UPDATE,
        target_type: TargetType.LOGISTICS,
        target_id: 'daily_refresh',
        details: {
          description: `每日物流信息自动刷新，成功 ${result.successCount + truncatedResult.successCount} 个，失败: ${result.failedCount + truncatedResult.failedCount} 个`,
          success_count: result.successCount + truncatedResult.successCount,
          failed_count: result.failedCount + truncatedResult.failedCount,
          errors: allErrors,
          duration_seconds: duration,
        },
        ip_address: '127.0.0.1',
      });
    } catch (error) {
      this.logger.error('每日物流信息刷新任务执行失败:', error);
      allErrors.push(error.message);

      const duration = Math.floor((Date.now() - startTime) / 1000);
      this.logger.log(
        `物流信息更新完成，耗时: ${duration}秒，成功: 0，失败: 0`,
      );
      if (allErrors.length > 0) {
        this.logger.log(`错误信息:`, allErrors);
      }

      await this.operationLogsService.createLog({
        user_id: null,
        username: 'system',
        operation_type: OperationType.UPDATE,
        target_type: TargetType.LOGISTICS,
        target_id: 'daily_refresh',
        details: {
          description: `每日物流信息自动刷新，成功 0 个，失败 0 个`,
          success_count: 0,
          failed_count: 0,
          errors: allErrors,
          duration_seconds: duration,
        },
        ip_address: '127.0.0.1',
      });
    } finally {
      await this.distributedLockService.releaseLock(lockKey);
    }
  }

  @Cron('0 30 12 * * *', {
    name: 'logistics-noon-refresh',
    timeZone: 'Asia/Shanghai',
  })
  async handleNoonLogisticsRefresh() {
    this.logger.log('开始执行中午物流信息刷新任务...');

    const lockKey = 'logistics-noon-refresh';
    const acquired = await this.distributedLockService.acquireLock(
      lockKey,
      600000,
    ); // 10分钟

    if (!acquired) {
      this.logger.warn('无法获取分布式锁，跳过本次任务执行');
      return;
    }

    const startTime = Date.now();
    const allErrors: string[] = [];

    try {
      const result = await this.executeLogisticsRefresh(allErrors);

      const truncatedResult = await this.refreshTruncatedTrackingOrders(allErrors);

      const duration = Math.floor((Date.now() - startTime) / 1000);
      this.logger.log(
        `物流信息更新完成，耗时: ${duration}秒，成功: ${result.successCount + truncatedResult.successCount}，失败: ${result.failedCount + truncatedResult.failedCount}`,
      );
      if (allErrors.length > 0) {
        this.logger.log(`错误信息:`, allErrors);
      }

      await this.operationLogsService.createLog({
        user_id: null,
        username: 'system',
        operation_type: OperationType.UPDATE,
        target_type: TargetType.LOGISTICS,
        target_id: 'noon_refresh',
        details: {
          description: `中午物流信息自动刷新，成功 ${result.successCount + truncatedResult.successCount} 个，失败: ${result.failedCount + truncatedResult.failedCount} 个`,
          success_count: result.successCount + truncatedResult.successCount,
          failed_count: result.failedCount + truncatedResult.failedCount,
          errors: allErrors,
          duration_seconds: duration,
        },
        ip_address: '127.0.0.1',
      });
    } catch (error) {
      this.logger.error('中午物流信息刷新任务执行失败:', error);
      allErrors.push(error.message);

      const duration = Math.floor((Date.now() - startTime) / 1000);
      this.logger.log(
        `物流信息更新完成，耗时: ${duration}秒，成功: 0，失败: 0`,
      );
      if (allErrors.length > 0) {
        this.logger.log(`错误信息:`, allErrors);
      }

      await this.operationLogsService.createLog({
        user_id: null,
        username: 'system',
        operation_type: OperationType.UPDATE,
        target_type: TargetType.LOGISTICS,
        target_id: 'noon_refresh',
        details: {
          description: `中午物流信息自动刷新，成功 0 个，失败 0 个`,
          success_count: 0,
          failed_count: 0,
          errors: allErrors,
          duration_seconds: duration,
        },
        ip_address: '127.0.0.1',
      });
    } finally {
      await this.distributedLockService.releaseLock(lockKey);
    }
  }

  async triggerManualRefresh(triggeredBy: string, ipAddress?: string) {
    this.logger.log(`手动触发物流信息刷新任务，操作者: ${triggeredBy}`);

    const startTime = Date.now();
    const allErrors: string[] = [];

    try {
      const result = await this.executeLogisticsRefresh(allErrors);

      const truncatedResult = await this.refreshTruncatedTrackingOrders(allErrors);

      const duration = Math.floor((Date.now() - startTime) / 1000);
      this.logger.log(
        `物流信息更新完成，耗时: ${duration}秒，成功: ${result.successCount + truncatedResult.successCount}，失败: ${result.failedCount + truncatedResult.failedCount}`,
      );
      if (allErrors.length > 0) {
        this.logger.log(`错误信息:`, allErrors);
      }

      await this.operationLogsService.createLog({
        user_id: null,
        username: triggeredBy,
        operation_type: OperationType.UPDATE,
        target_type: TargetType.LOGISTICS,
        target_id: 'manual_refresh',
        details: {
          description: `手动触发物流信息刷新，成功 ${result.successCount + truncatedResult.successCount} 个，失败: ${result.failedCount + truncatedResult.failedCount} 个`,
          success_count: result.successCount + truncatedResult.successCount,
          failed_count: result.failedCount + truncatedResult.failedCount,
          errors: allErrors,
          duration_seconds: duration,
        },
        ip_address: ipAddress || '127.0.0.1',
      });

      return {
        success: true,
        successCount: result.successCount + truncatedResult.successCount,
        failedCount: result.failedCount + truncatedResult.failedCount,
        errors: allErrors,
      };
    } catch (error) {
      this.logger.error('手动物流信息刷新任务执行失败:', error);
      allErrors.push(error.message);

      const duration = Math.floor((Date.now() - startTime) / 1000);
      this.logger.log(
        `物流信息更新完成，耗时: ${duration}秒，成功: 0，失败: 0`,
      );
      if (allErrors.length > 0) {
        this.logger.log(`错误信息:`, allErrors);
      }

      await this.operationLogsService.createLog({
        user_id: null,
        username: triggeredBy,
        operation_type: OperationType.UPDATE,
        target_type: TargetType.LOGISTICS,
        target_id: 'manual_refresh',
        details: {
          description: `手动物流信息刷新，成功 0 个，失败 0 个`,
          success_count: 0,
          failed_count: 0,
          errors: allErrors,
          duration_seconds: duration,
        },
        ip_address: ipAddress || '127.0.0.1',
      });

      return {
        success: false,
        successCount: 0,
        failedCount: 0,
        errors: allErrors,
      };
    }
  }

  async cancelTask(taskId: number, cancelledBy: string): Promise<any> {
    this.logger.log(`取消导入任务请求，任务ID: ${taskId}, 操作人: ${cancelledBy}`);

    const task = await this.taskExecutionRepository.findOne({
      where: { id: taskId },
    });

    if (!task) {
      this.logger.warn(`取消任务失败：任务不存在，任务ID: ${taskId}`);
      return {
        success: false,
        message: '任务不存在',
      };
    }

    if (task.status !== TaskStatus.RUNNING) {
      this.logger.warn(`取消任务失败：任务不在运行中，任务ID: ${taskId}, 当前状态: ${task.status}`);
      return {
        success: false,
        message: `任务状态为 ${task.status}，无法取消`,
      };
    }

    try {
      const progressAtCancel = task.progress_percent;
      const successAtCancel = task.success_orders || 0;
      const failedAtCancel = task.failed_orders || 0;
      const phaseAtCancel = task.phase || 'unknown';

      await this.taskExecutionRepository.update(taskId, {
        status: TaskStatus.CANCELLED,
        completed_at: new Date(),
        error_message: `任务已被用户 ${cancelledBy} 取消`,
        details: {
          ...(task.details || {}),
          cancelled_at: new Date().toISOString(),
          cancelled_by: cancelledBy,
          progress_at_cancel: progressAtCancel,
          success_at_cancel: successAtCancel,
          failed_at_cancel: failedAtCancel,
          phase_at_cancel: phaseAtCancel,
        },
      });

      await this.operationLogsService.createLog({
        user_id: null,
        username: cancelledBy,
        operation_type: OperationType.CANCEL,
        target_type: TargetType.TASK,
        target_id: String(taskId),
        details: {
          description: `取消导入任务成功`,
          task_name: task.task_name,
          task_type: task.task_type,
          progress_at_cancel: progressAtCancel,
          success_at_cancel: successAtCancel,
          failed_at_cancel: failedAtCancel,
          phase_at_cancel: phaseAtCancel,
        },
        ip_address: '127.0.0.1',
      });

      this.logger.log(`取消任务成功，任务ID: ${taskId}, 取消时进度: ${progressAtCancel}%`);

      return {
        success: true,
        message: '任务已取消',
        data: {
          task_id: taskId,
          task_name: task.task_name,
          cancelled_by: cancelledBy,
          progress_at_cancel: progressAtCancel,
          success_at_cancel: successAtCancel,
          failed_at_cancel: failedAtCancel,
          phase_at_cancel: phaseAtCancel,
          cancelled_at: new Date().toISOString(),
        },
      };
    } catch (error) {
      this.logger.error(`取消任务失败，任务ID: ${taskId}`, error);

      await this.operationLogsService.createLog({
        user_id: null,
        username: cancelledBy,
        operation_type: OperationType.CANCEL,
        target_type: TargetType.TASK,
        target_id: String(taskId),
        details: {
          description: `取消导入任务失败`,
          task_name: task?.task_name,
          error: error.message,
        },
        ip_address: '127.0.0.1',
      });

      return {
        success: false,
        message: `取消任务失败: ${error.message}`,
      };
    }
  }

  private async executeLogisticsRefresh(
    allErrors: string[],
  ): Promise<{ successCount: number; failedCount: number }> {
    const startTime = Date.now();
    let successCount = 0;
    let failedCount = 0;

    try {
      this.logger.log('开始更新所有订单的物流信息...');

      const { orders } = await this.ordersService.getOrders({
        is_archived: false,
      });

      const activeOrders = orders.filter(
        (order) => order.status !== 'delivered' && order.status !== 'agent_pickup' && order.status !== 'cancelled',
      );

      if (activeOrders.length === 0) {
        this.logger.log('没有需要更新物流信息的订单');
        return { successCount, failedCount };
      }

      this.logger.log(`找到 ${activeOrders.length} 个活跃订单需要更新物流信息`);

      const ordersByCarrier = activeOrders.reduce(
        (acc, order) => {
          if (!order.carrier) {
            this.logger.warn(`订单 ${order.id} 缺少快递公司信息，跳过处理`);
            allErrors.push(`订单 ${order.id} 缺少快递公司信息，跳过处理`);
            return acc;
          }
          if (!acc[order.carrier]) {
            acc[order.carrier] = [];
          }
          acc[order.carrier].push(order);
          return acc;
        },
        {} as Record<string, any[]>,
      );

      this.logger.log(
        `按快递公司分组: ${Object.keys(ordersByCarrier).length} 个`,
      );
      this.logger.log(
        `分组详情:`,
        Object.entries(ordersByCarrier).map(
          ([k, v]: [string, any[]]) => `${k}: ${v.length}个订单`,
        ),
      );

      for (const [carrier, orders] of Object.entries(ordersByCarrier)) {
        try {
          this.logger.log(`=== 开始处理快递公司 ${carrier} 的订单 ===`);
          this.logger.log(`订单数: ${(orders as any[]).length}`);

          const kddhList = (orders as any[]).map((o: any) => {
            const tail =
              o.details?.phone && o.details.phone.length >= 4
                ? o.details.phone.slice(-4)
                : '';
            return tail ? `${o.order_number}||${tail}` : o.order_number;
          });

          const kddhsString = kddhList.join(',');

          const carrierInfo =
            this.trackingNumberRecognitionService.getCodeByName(carrier);
          if (!carrierInfo) {
            const errorMsg = `承运商 ${carrier} 无法映射编码`;
            this.logger.error(errorMsg);
            allErrors.push(errorMsg);
            failedCount += (orders as any[]).length;
            continue;
          }

          const carrierCode = carrierInfo.carrierCode;
          this.logger.log(`转换快递公司名称: ${carrier} -> ${carrierCode}`);

          this.logger.log(
            `订单号和手机号:`,
            (orders as any[]).map(
              (o) => `${o.order_number}||${o.details?.phone?.slice(-4) || ''}`,
            ),
          );

          const createRes =
            await this.logisticsQueryService.createLogisticsTask({
              kdgs: carrierCode,
              kddhs: kddhsString,
              zffs: 'jinbi',
              isBackTaskName: 'yes',
            });

          this.logger.log(`创建任务响应:`, createRes);

          if (!createRes.success || createRes.data?.code !== 1) {
            const errorMsg = `为快递公司 ${carrier} 创建任务失败: ${createRes.data?.msg || createRes.message || '未知错误'}`;
            this.logger.error(errorMsg);
            allErrors.push(errorMsg);
            failedCount += (orders as any[]).length;
            continue;
          }

          const taskName = createRes.data.msg;
          this.logger.log(`创建任务成功，任务名称: ${taskName}`);

          let logisticsResults: any[] = [];
          let retries = 0;
          const maxRetries = 240;
          let taskCompleted = false;
          let lastRequestTime = 0;
          const minRequestInterval = 10000;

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
                    allErrors.push(errorMsg);
                  }
                } else {
                  const errorMsg = `轮询请求失败: ${selectRes.message || '网络错误'}`;
                  this.logger.error(errorMsg);
                  allErrors.push(errorMsg);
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
              allErrors.push(errorMsg);
            }
            retries++;
          }

          if (logisticsResults.length > 0) {
            this.logger.log(
              `为快递公司 ${carrier} 获取到 ${logisticsResults.length} 条物流信息`,
            );

            for (const logisticsInfo of logisticsResults) {
              const order = (orders as any[]).find(
                (o: any) => o.order_number === logisticsInfo.kddh,
              );
              if (order) {
                try {
                  await this.updateSingleOrderWithLogisticsData(
                    order,
                    logisticsInfo,
                  );
                  successCount++;
                } catch (error) {
                  const errorMsg = `更新订单 ${order.id} 物流信息失败: ${(error as Error).message}`;
                  this.logger.error(errorMsg);
                  allErrors.push(errorMsg);
                  failedCount++;
                }
              }
            }
          } else {
            const errorMsg = `为快递公司 ${carrier} 未获取到物流信息`;
            this.logger.error(errorMsg);
            allErrors.push(errorMsg);
            failedCount += (orders as any[]).length;
          }
        } catch (error) {
          const errorMsg = `处理快递公司 ${carrier} 的订单失败: ${(error as Error).message}`;
          this.logger.error(errorMsg);
          allErrors.push(errorMsg);
          failedCount += (orders as any[]).length;
        }
      }

      const duration = Math.floor((Date.now() - startTime) / 1000);
      this.logger.log(
        `物流信息更新完成，耗时: ${duration}秒，成功: ${successCount}，失败: ${failedCount}`,
      );
      if (allErrors.length > 0) {
        this.logger.log(`错误信息:`, allErrors);
      }
    } catch (error) {
      this.logger.error('执行物流信息刷新失败:', error);
      throw error;
    }

    return { successCount, failedCount };
  }

  private async updateSingleOrderWithLogisticsData(
    order: any,
    logisticsInfo: any,
  ): Promise<void> {
    const orderStatusStr = this.logisticsUtilService.mapLogisticsStatus(
      logisticsInfo.wuliuzhuangtai,
    );
    let orderStatus: OrderStatus;

    switch (orderStatusStr) {
      case 'pending':
        orderStatus = OrderStatus.PENDING;
        break;
      case 'in_transit':
        orderStatus = OrderStatus.IN_TRANSIT;
        break;
      case 'delivered':
        orderStatus = OrderStatus.DELIVERED;
        break;
      case 'agent_pickup':
        orderStatus = OrderStatus.AGENT_PICKUP;
        break;
      case 'returned':
        orderStatus = OrderStatus.RETURNED;
        break;
      case 'exception':
        orderStatus = OrderStatus.EXCEPTION;
        break;
      default:
        this.logger.warn(
          `订单 ${order.id} 状态转换失败: orderStatusStr="${orderStatusStr}"，使用默认状态 PENDING`,
        );
        orderStatus = OrderStatus.PENDING;
        break;
    }

    let warningStatus = 'none';

    // ❌ 注释掉从 xiangxiwuliu 解析 trackingNodes 的复杂逻辑
    // const trackingNodes = this.logisticsUtilService.parseTrackingDetails(
    //   logisticsInfo.xiangxiwuliu || '',
    // );

    if (orderStatus === OrderStatus.EXCEPTION) {
      warningStatus = 'transit_abnormal';
    } else {
      // ❌ 注释掉从 trackingNodes 中识别已签收和退回的逻辑
      // if (trackingNodes.length > 0) {
      //   const latestTracking = trackingNodes[0];
      //   if (
      //     latestTracking.description.includes('送货上门') ||
      //     latestTracking.description.includes('已签收') ||
      //     latestTracking.description.includes('签收') ||
      //     latestTracking.description.includes('取出') ||
      //     latestTracking.description.includes('已从代收点取出') ||
      //     latestTracking.description.includes('包裹已从代收点取出') ||
      //     latestTracking.description.includes('包裹已送至') ||
      //     latestTracking.description.includes('代收') ||
      //     latestTracking.description.includes('送达代收点')
      //   ) {
      //     orderStatus = OrderStatus.DELIVERED;
      //     warningStatus = 'none';
      //   } else if (
      //     latestTracking.description.includes('退回') ||
      //     latestTracking.description.includes('被退回')
      //   ) {
      //     orderStatus = OrderStatus.RETURNED;
      //     warningStatus = 'none';
      //   }
      // }

      // ❌ 注释掉从 wuliuzhuangtai 和 xiangxiwuliu 中识别异常的复杂逻辑
      // const hasAbnormal =
      //   logisticsInfo.wuliuzhuangtai.includes('异常') ||
      //   logisticsInfo.xiangxiwuliu.includes('异常') ||
      //   logisticsInfo.wuliuzhuangtai.includes('问题') ||
      //   logisticsInfo.xiangxiwuliu.includes('问题') ||
      //   logisticsInfo.wuliuzhuangtai.includes('失败') ||
      //   logisticsInfo.xiangxiwuliu.includes('失败') ||
      //   logisticsInfo.wuliuzhuangtai.includes('派送不成功') ||
      //   logisticsInfo.xiangxiwuliu.includes('派送不成功') ||
      //   logisticsInfo.wuliuzhuangtai.includes('未妥投') ||
      //   logisticsInfo.xiangxiwuliu.includes('未妥投') ||
      //   logisticsInfo.wuliuzhuangtai.includes('反签收') ||
      //   logisticsInfo.xiangxiwuliu.includes('反签收') ||
      //   logisticsInfo.wuliuzhuangtai.includes('拒签') ||
      //   logisticsInfo.xiangxiwuliu.includes('拒签') ||
      //   logisticsInfo.wuliuzhuangtai.includes('退件') ||
      //   logisticsInfo.xiangxiwuliu.includes('退件') ||
      //   logisticsInfo.wuliuzhuangtai.includes('无法') ||
      //   logisticsInfo.xiangxiwuliu.includes('无法') ||
      //   logisticsInfo.wuliuzhuangtai.includes('未通过') ||
      //   logisticsInfo.xiangxiwuliu.includes('未通过') ||
      //   logisticsInfo.wuliuzhuangtai.includes('异常件') ||
      //   logisticsInfo.xiangxiwuliu.includes('异常件') ||
      //   logisticsInfo.wuliuzhuangtai.includes('客户已取消寄件') ||
      //   logisticsInfo.xiangxiwuliu.includes('客户已取消寄件') ||
      //   logisticsInfo.wuliuzhuangtai.includes('您的快件取消成功') ||
      //   logisticsInfo.xiangxiwuliu.includes('您的快件取消成功') ||
      //   logisticsInfo.wuliuzhuangtai.includes('拒收') ||
      //   logisticsInfo.xiangxiwuliu.includes('拒收') ||
      //   logisticsInfo.wuliuzhuangtai.includes('待进一步处理') ||
      //   logisticsInfo.xiangxiwuliu.includes('待进一步处理') ||
      //   logisticsInfo.wuliuzhuangtai.includes('问题件') ||
      //   logisticsInfo.xiangxiwuliu.includes('问题件') ||
      //   logisticsInfo.wuliuzhuangtai.includes('转寄更改单') ||
      //   logisticsInfo.xiangxiwuliu.includes('转寄更改单') ||
      //   logisticsInfo.wuliuzhuangtai.includes('退货') ||
      //   logisticsInfo.xiangxiwuliu.includes('退货') ||
      //   logisticsInfo.wuliuzhuangtai.includes('无法正常派送') ||
      //   logisticsInfo.xiangxiwuliu.includes('无法正常派送') ||
      //   logisticsInfo.wuliuzhuangtai.includes('地址不详') ||
      //   logisticsInfo.xiangxiwuliu.includes('地址不详') ||
      //   logisticsInfo.wuliuzhuangtai.includes('无法找到') ||
      //   logisticsInfo.xiangxiwuliu.includes('无法找到') ||
      //   logisticsInfo.wuliuzhuangtai.includes('暂未联系上客户') ||
      //   logisticsInfo.xiangxiwuliu.includes('暂未联系上客户') ||
      //   logisticsInfo.wuliuzhuangtai.includes('电话无人接听') ||
      //   logisticsInfo.xiangxiwuliu.includes('电话无人接听') ||
      //   logisticsInfo.wuliuzhuangtai.includes('无法接通') ||
      //   logisticsInfo.xiangxiwuliu.includes('无法接通') ||
      //   logisticsInfo.wuliuzhuangtai.includes('关机') ||
      //   logisticsInfo.xiangxiwuliu.includes('关机');

      // if (hasAbnormal) {
      //   orderStatus = OrderStatus.EXCEPTION;
      //   warningStatus = 'transit_abnormal';
      // }
    }

    if (
      !this.logisticsUtilService.shouldUpdateOrderStatus(
        order.status,
        orderStatus,
      )
    ) {
      this.logger.log(
        `订单 ${order.id} 状态不需要更新: ${order.status} -> ${orderStatus}`,
      );
      return;
    }

    await this.ordersService.updateOrderStatus(order.id, {
      status: orderStatus,
      warning_status: warningStatus,
      source: 'scheduled_refresh',
      details: {
        ...order.details,
        trackingInfo: logisticsInfo,
        // ❌ 注释掉 trackingNodes，因为已经注释掉了解析逻辑
        // tracking: trackingNodes,
        tracking: [],
        lastTrackingUpdate: new Date().toISOString(),
        logisticsQueryFailed: false,
        logisticsQueryErrorMessage: '',
        trackingTruncated: logisticsInfo.xiangxiwuliu === '//太长省略//',
      },
    });

    this.logger.log(
      `订单 ${order.id} 状态已更新: ${order.status} -> ${orderStatus}`,
    );
  }

  private async refreshTruncatedTrackingOrders(
    allErrors: string[],
  ): Promise<{ successCount: number; failedCount: number }> {
    this.logger.log('=== 开始补全轨迹截断订单 ===');

    const { orders } = await this.ordersService.getOrders({
      is_archived: false,
    });

    const truncatedOrders = orders.filter(
      (order: any) =>
        order.status !== 'delivered' &&
        order.status !== 'agent_pickup' &&
        order.status !== 'cancelled' &&
        order.details?.trackingInfo?.trackingTruncated === true,
    );

    if (truncatedOrders.length === 0) {
      this.logger.log('没有需要补全轨迹的订单');
      return { successCount: 0, failedCount: 0 };
    }

    this.logger.log(`找到 ${truncatedOrders.length} 个轨迹截断订单需要补全`);

    let successCount = 0;
    let failedCount = 0;

    for (const order of truncatedOrders) {
      try {
        const carrier = order.carrier || order.carrier_code;
        if (!carrier) {
          this.logger.warn(`订单 ${order.id} 缺少快递公司信息，跳过`);
          failedCount++;
          continue;
        }

        const receiverPhone = order.details?.phone || order.receiverPhone || '';
        const kddh = this.logisticsUtilService.requiresPhoneVerification(carrier) && receiverPhone.length >= 4
          ? `${order.order_number}||${receiverPhone.slice(-4)}`
          : order.order_number;

        const createRes = await this.logisticsQueryService.createLogisticsTask({
          kdgs: carrier,
          kddhs: kddh,
          zffs: 'jinbi',
          isBackTaskName: 'yes',
        });

        if (!createRes.success || createRes.data?.code !== 1) {
          this.logger.warn(`订单 ${order.id} 单条查询任务创建失败: ${createRes.data?.msg || '未知错误'}`);
          failedCount++;
          continue;
        }

        const taskName = createRes.data.msg;
        let singleResult: any = null;
        let retries = 0;
        const maxRetries = 30;

        while (retries < maxRetries) {
          const selectRes = await this.logisticsQueryService.getLogisticsResult({
            taskname: taskName,
            pageno: 1,
          });

          if (selectRes.success && selectRes.data?.code === 1) {
            const { jindu, list } = selectRes.data.msg;
            if (jindu === 100 && list && list.length > 0) {
              singleResult = list[0];
              break;
            }
          }

          retries++;
          await new Promise((resolve) => setTimeout(resolve, 3000));
        }

        if (!singleResult) {
          this.logger.warn(`订单 ${order.id} 单条查询超时`);
          failedCount++;
          continue;
        }

        if (singleResult.xiangxiwuliu && singleResult.xiangxiwuliu !== '//太长省略//') {
          const trackingNodes = this.logisticsUtilService.parseTrackingDetails(singleResult.xiangxiwuliu);

          await this.ordersService.updateOrderStatus(order.id, {
            status: order.status,
            warning_status: order.warning_status,
            source: 'tracking_completion',
            details: {
              ...order.details,
              trackingInfo: {
                ...order.details?.trackingInfo,
                status: singleResult.wuliuzhuangtai,
                latestTime: singleResult.zuixinshijian,
                latestInfo: singleResult.zuihouwuliu,
                steps: singleResult.xiangxiwuliu,
                lastTrackingUpdate: new Date().toISOString(),
                trackingTruncated: false,
              },
              tracking: trackingNodes,
              timeline: trackingNodes,
            },
          });

          this.logger.log(`订单 ${order.id} 轨迹补全成功，共 ${trackingNodes.length} 条`);
          successCount++;
        } else {
          this.logger.warn(`订单 ${order.id} 单条查询返回的轨迹仍然被截断`);
          failedCount++;
        }

        await new Promise((resolve) => setTimeout(resolve, 2000));
      } catch (error) {
        const errorMsg = `订单 ${order.id} 轨迹补全失败: ${(error as Error).message}`;
        this.logger.error(errorMsg);
        allErrors.push(errorMsg);
        failedCount++;
      }
    }

    this.logger.log(`=== 轨迹补全完成，成功: ${successCount}，失败: ${failedCount} ===`);
    return { successCount, failedCount };
  }

  private async httpPostForm(url: string, data: any): Promise<any> {
    try {
      const response = await firstValueFrom(
        this.httpService.post(url, new URLSearchParams(data), {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
        }),
      );
      return response.data;
    } catch (error) {
      this.logger.error(`HTTP POST 请求失败: ${url}`, error);
      throw error;
    }
  }
}
