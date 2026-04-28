import {
  Entity,
  Column,
  PrimaryGeneratedColumn,
  CreateDateColumn,
  UpdateDateColumn,
  Index,
} from 'typeorm';

export enum FailedExportStatus {
  PENDING = 'pending',
  EXPORTED = 'exported',
  FAILED = 'failed',
  DELETED = 'deleted',
}

@Entity('failed_export_records')
@Index(['task_id'])
@Index(['created_at'])
export class FailedExportRecord {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'int' })
  task_id: number;

  @Column({ length: 100 })
  task_name: string;

  @Column({ type: 'text', nullable: true })
  order_number: string;

  @Column({ type: 'text', nullable: true })
  customer_name: string;

  @Column({ type: 'text', nullable: true })
  error_reason: string;

  @Column({ type: 'enum', enum: FailedExportStatus, default: FailedExportStatus.PENDING })
  status: FailedExportStatus;

  @Column({ length: 255, nullable: true })
  exported_file_name: string;

  @Column({ type: 'timestamp', nullable: true })
  exported_at: Date;

  @Column({ length: 50, nullable: true })
  exported_by: string;

  @Column({ type: 'json', nullable: true })
  original_data: any;

  @Column({ type: 'text', nullable: true })
  remark: string;

  @CreateDateColumn()
  created_at: Date;

  @UpdateDateColumn()
  updated_at: Date;
}
