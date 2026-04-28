import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Param,
  Body,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { FailedExportService } from '../services/failed-export.service';
import { FailedExportStatus } from '../entities/failed-export-record.entity';

@Controller('failed-export-records')
@UseGuards(JwtAuthGuard)
export class FailedExportController {
  constructor(private readonly failedExportService: FailedExportService) {}

  @Get()
  async findAll(
    @Query('page') page: string = '1',
    @Query('pageSize') pageSize: string = '20',
    @Query('searchText') searchText: string,
    @Query('taskId') taskId: string,
    @Query('status') status: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
  ) {
    const result = await this.failedExportService.findAll({
      page: parseInt(page, 10) || 1,
      pageSize: parseInt(pageSize, 10) || 20,
      searchText,
      taskId: taskId ? parseInt(taskId, 10) : undefined,
      status: status as FailedExportStatus,
      startDate,
      endDate,
    });
    return { success: true, data: result };
  }

  @Get('statistics')
  async getStatistics() {
    const statistics = await this.failedExportService.getStatistics();
    return { success: true, data: statistics };
  }

  @Get(':id')
  async findById(@Param('id') id: string) {
    const record = await this.failedExportService.findById(parseInt(id, 10));
    if (!record) {
      return { success: false, message: 'Record not found' };
    }
    return { success: true, data: record };
  }

  @Get('task/:taskId')
  async findByTaskId(@Param('taskId') taskId: string) {
    const records = await this.failedExportService.findByTaskId(parseInt(taskId, 10));
    return { success: true, data: records };
  }

  @Put(':id/status')
  async updateStatus(
    @Param('id') id: string,
    @Body() body: { status: FailedExportStatus; fileName?: string },
  ) {
    await this.failedExportService.updateStatus(parseInt(id, 10), body.status, body.fileName);
    return { success: true, message: 'Status updated successfully' };
  }

  @Delete(':id')
  async deleteRecord(@Param('id') id: string) {
    await this.failedExportService.deleteRecord(parseInt(id, 10));
    return { success: true, message: 'Record deleted successfully' };
  }

  @Post('batch-delete')
  async batchDelete(@Body() body: { ids: number[] }) {
    if (!body.ids || !Array.isArray(body.ids) || body.ids.length === 0) {
      return { success: false, message: 'Invalid IDs array' };
    }
    await this.failedExportService.deleteRecords(body.ids);
    return { success: true, message: `${body.ids.length} records deleted successfully` };
  }

  @Delete(':id/permanent')
  async permanentDelete(@Param('id') id: string) {
    await this.failedExportService.hardDeleteRecord(parseInt(id, 10));
    return { success: true, message: 'Record permanently deleted' };
  }

  @Post('batch-permanent-delete')
  async batchPermanentDelete(@Body() body: { ids: number[] }) {
    if (!body.ids || !Array.isArray(body.ids) || body.ids.length === 0) {
      return { success: false, message: 'Invalid IDs array' };
    }
    await this.failedExportService.hardDeleteRecords(body.ids);
    return { success: true, message: `${body.ids.length} records permanently deleted` };
  }
}
