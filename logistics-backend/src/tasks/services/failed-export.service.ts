import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Like, Between, In } from 'typeorm';
import { FailedExportRecord, FailedExportStatus } from '../entities/failed-export-record.entity';

@Injectable()
export class FailedExportService {
  constructor(
    @InjectRepository(FailedExportRecord)
    private readonly failedExportRepository: Repository<FailedExportRecord>,
  ) {}

  async createRecord(data: {
    task_id: number;
    task_name: string;
    order_number: string;
    customer_name?: string;
    error_reason: string;
    original_data?: any;
    exported_by?: string;
  }): Promise<FailedExportRecord> {
    const record = this.failedExportRepository.create({
      ...data,
      status: FailedExportStatus.PENDING,
    });
    return this.failedExportRepository.save(record);
  }

  async createRecordsFromTask(taskId: number, taskName: string, failedOrdersData: any[], exportedBy: string): Promise<FailedExportRecord[]> {
    const records: Partial<FailedExportRecord>[] = failedOrdersData.map(order => ({
      task_id: taskId,
      task_name: taskName,
      order_number: order.order_number || order.orderNumber || '',
      customer_name: order.customer_name || order.customerName || '',
      error_reason: order.error_reason || order.errorMessage || 'Unknown error',
      status: FailedExportStatus.PENDING,
      original_data: order,
      exported_by: exportedBy,
    }));

    return this.failedExportRepository.save(records);
  }

  async findAll(params: {
    page?: number;
    pageSize?: number;
    searchText?: string;
    taskId?: number;
    status?: FailedExportStatus;
    startDate?: string;
    endDate?: string;
  }): Promise<{ records: FailedExportRecord[]; total: number }> {
    const {
      page = 1,
      pageSize = 20,
      searchText,
      taskId,
      status,
      startDate,
      endDate,
    } = params;

    const query = this.failedExportRepository.createQueryBuilder('record');

    if (searchText) {
      query.andWhere(
        '(record.order_number LIKE :searchText OR record.customer_name LIKE :searchText OR record.error_reason LIKE :searchText)',
        { searchText: `%${searchText}%` },
      );
    }

    if (taskId) {
      query.andWhere('record.task_id = :taskId', { taskId });
    }

    if (status) {
      query.andWhere('record.status = :status', { status });
    }

    if (startDate && endDate) {
      query.andWhere('record.created_at BETWEEN :startDate AND :endDate', {
        startDate: new Date(startDate),
        endDate: new Date(endDate),
      });
    }

    query.orderBy('record.created_at', 'DESC');
    query.skip((page - 1) * pageSize);
    query.take(pageSize);

    const [records, total] = await query.getManyAndCount();
    return { records, total };
  }

  async findById(id: number): Promise<FailedExportRecord | null> {
    return this.failedExportRepository.findOne({ where: { id } });
  }

  async findByTaskId(taskId: number): Promise<FailedExportRecord[]> {
    return this.failedExportRepository.find({
      where: { task_id: taskId },
      order: { created_at: 'DESC' },
    });
  }

  async updateStatus(id: number, status: FailedExportStatus, fileName?: string): Promise<void> {
    await this.failedExportRepository.update(id, {
      status,
      exported_file_name: fileName,
      exported_at: status === FailedExportStatus.EXPORTED ? new Date() : undefined,
    });
  }

  async deleteRecord(id: number): Promise<void> {
    await this.failedExportRepository.update(id, { status: FailedExportStatus.DELETED });
  }

  async deleteRecords(ids: number[]): Promise<void> {
    await this.failedExportRepository.update(ids, { status: FailedExportStatus.DELETED });
  }

  async hardDeleteRecord(id: number): Promise<void> {
    await this.failedExportRepository.delete(id);
  }

  async hardDeleteRecords(ids: number[]): Promise<void> {
    await this.failedExportRepository.delete(ids);
  }

  async permanentDeleteByTaskId(taskId: number): Promise<void> {
    await this.failedExportRepository.delete({ task_id: taskId });
  }

  async getStatistics(): Promise<{
    total: number;
    pending: number;
    exported: number;
    failed: number;
    deleted: number;
  }> {
    const total = await this.failedExportRepository.count();
    const pending = await this.failedExportRepository.count({ where: { status: FailedExportStatus.PENDING } });
    const exported = await this.failedExportRepository.count({ where: { status: FailedExportStatus.EXPORTED } });
    const failed = await this.failedExportRepository.count({ where: { status: FailedExportStatus.FAILED } });
    const deleted = await this.failedExportRepository.count({ where: { status: FailedExportStatus.DELETED } });

    return { total, pending, exported, failed, deleted };
  }
}
