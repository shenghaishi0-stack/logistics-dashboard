import { Controller, Post, Body, UseGuards, Get, Param, Inject } from '@nestjs/common';
import { TasksService } from '../services/tasks.service';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TaskExecution, TaskType, TaskStatus } from '../entities/task-execution.entity';

@Controller('tasks')
@UseGuards(JwtAuthGuard)
export class TasksController {
  constructor(
    private readonly tasksService: TasksService,
    @InjectRepository(TaskExecution)
    private readonly taskExecutionRepository: Repository<TaskExecution>,
  ) {}

  @Post('refresh')
  async triggerManualRefresh(
    @Body('triggered_by') triggeredBy: string,
    @Body('ip_address') ipAddress?: string,
  ) {
    return await this.tasksService.triggerManualRefresh(triggeredBy, ipAddress);
  }

  @Post('cancel/:taskId')
  async cancelTask(
    @Param('taskId') taskId: string,
    @Body('cancelled_by') cancelledBy: string,
  ) {
    return await this.tasksService.cancelTask(parseInt(taskId, 10), cancelledBy);
  }

  @Get('progress/:taskId')
  async getTaskProgress(@Param('taskId') taskId: string) {
    const task = await this.taskExecutionRepository.findOne({
      where: { id: parseInt(taskId, 10) },
    });
    if (!task) {
      return { success: false, message: '任务不存在' };
    }
    return {
      success: true,
      data: {
        id: task.id,
        task_name: task.task_name,
        task_type: task.task_type,
        status: task.status,
        progress_percent: task.progress_percent,
        phase: task.phase,
        total_orders: task.total_orders,
        success_orders: task.success_orders,
        failed_orders: task.failed_orders,
        skipped_orders: task.skipped_orders,
        error_message: task.error_message,
        duration_seconds: task.duration_seconds,
        started_at: task.started_at,
        completed_at: task.completed_at,
        details: task.details,
      },
    };
  }

  @Get('progress')
  async getLatestImportTask() {
    const task = await this.taskExecutionRepository.findOne({
      where: {
        task_type: TaskType.FILE_IMPORT,
        status: TaskStatus.RUNNING,
      },
      order: { created_at: 'DESC' },
    });
    if (!task) {
      const latest = await this.taskExecutionRepository.findOne({
        where: { task_type: TaskType.FILE_IMPORT },
        order: { created_at: 'DESC' },
      });
      return {
        success: true,
        data: latest ? {
          id: latest.id,
          task_name: latest.task_name,
          task_type: latest.task_type,
          status: latest.status,
          progress_percent: latest.progress_percent,
          phase: latest.phase,
          total_orders: latest.total_orders,
          success_orders: latest.success_orders,
          failed_orders: latest.failed_orders,
          skipped_orders: latest.skipped_orders,
          error_message: latest.error_message,
          duration_seconds: latest.duration_seconds,
          started_at: latest.started_at,
          completed_at: latest.completed_at,
          details: latest.details,
        } : null,
      };
    }
    return {
      success: true,
      data: {
        id: task.id,
        task_name: task.task_name,
        task_type: task.task_type,
        status: task.status,
        progress_percent: task.progress_percent,
        phase: task.phase,
        total_orders: task.total_orders,
        success_orders: task.success_orders,
        failed_orders: task.failed_orders,
        skipped_orders: task.skipped_orders,
        error_message: task.error_message,
        duration_seconds: task.duration_seconds,
        started_at: task.started_at,
        completed_at: task.completed_at,
        details: task.details,
      },
    };
  }
}
