import { Controller, Get, Post, Body, Query, UseGuards } from '@nestjs/common';
import { OperationLogsService } from '../services/operation-logs.service';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';

@Controller('operation-logs')
// 默认所有操作日志接口都需要JWT认证
export class OperationLogsController {
  constructor(private readonly operationLogsService: OperationLogsService) {}

  // 查询操作日志
  @Get()
  @UseGuards(JwtAuthGuard)
  async getLogs(@Query() query) {
    const result = await this.operationLogsService.getLogs(query);
    return { success: true, data: result };
  }

  // 创建操作日志
  @Post()
  @UseGuards(JwtAuthGuard)
  async createLog(@Body() logData) {
    const result = await this.operationLogsService.createLog(logData);
    return { success: true, data: result };
  }

  // 公开接口：用于登出时记录日志（不需要认证）
  @Post('logout')
  async createLogoutLog(@Body() logData) {
    const result = await this.operationLogsService.createLog(logData);
    return { success: true, data: result };
  }
}
