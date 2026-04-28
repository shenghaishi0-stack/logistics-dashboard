import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { FailedExportRecord } from './entities/failed-export-record.entity';
import { FailedExportService } from './services/failed-export.service';

@Module({
  imports: [TypeOrmModule.forFeature([FailedExportRecord])],
  providers: [FailedExportService],
  exports: [FailedExportService],
})
export class FailedExportModule {}
