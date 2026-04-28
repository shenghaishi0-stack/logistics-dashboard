import {
  Controller,
  Post,
  Get,
  UseInterceptors,
  UploadedFile,
  Body,
  Request,
  UseGuards,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { OrdersService } from '../services/orders.service';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { OperationLogInterceptor } from '../../operation-logs/interceptors/operation-log.interceptor';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TaskExecution, TaskType, TaskStatus } from '../../tasks/entities/task-execution.entity';

@Controller('public')
export class PublicOrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    @InjectRepository(TaskExecution)
    private readonly taskExecutionRepository: Repository<TaskExecution>,
  ) {}

  @Post('orders/import/file')
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: 10 * 1024 * 1024,
      },
    }),
    OperationLogInterceptor,
  )
  async importFromFile(@UploadedFile() file: any, @Request() req: any) {
    if (!file) {
      return { success: false, message: '未找到上传的文件' };
    }

    const user = req.user;

    const task = this.taskExecutionRepository.create({
      task_name: `文件导入: ${file.originalname}`,
      task_type: TaskType.FILE_IMPORT,
      status: TaskStatus.RUNNING,
      total_orders: 0,
      progress_percent: 0,
      phase: 'uploading',
      started_at: new Date(),
      triggered_by: user?.username || 'system',
    });
    const savedTask = await this.taskExecutionRepository.save(task);

    this.ordersService.importFromFile(file, user, savedTask.id).catch((error) => {
      this.taskExecutionRepository.update(savedTask.id, {
        status: TaskStatus.FAILED,
        error_message: error.message,
        completed_at: new Date(),
      });
    });

    return { success: true, data: { taskId: savedTask.id, message: '导入任务已创建，正在后台执行' } };
  }

  @Get('orders/customers/pending-count')
  async getCustomersWithPendingCount() {
    const result = await this.ordersService.getCustomersWithPendingCount();
    return { success: true, data: result };
  }
}
