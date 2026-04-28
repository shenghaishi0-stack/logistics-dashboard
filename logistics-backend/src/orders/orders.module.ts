import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Order } from './entities/order.entity';
import { OrdersService } from './services/orders.service';
import { OrdersController } from './controllers/orders.controller';
import { PublicOrdersController } from './controllers/public-orders.controller';
import { LogisticsProxyModule } from '../logistics-proxy/logistics-proxy.module';
import { LogisticsUtilModule } from '../logistics-proxy/utils/logistics-util.module';
import { OperationLogsModule } from '../operation-logs/operation-logs.module';
import { TaskExecution } from '../tasks/entities/task-execution.entity';
import { FailedExportModule } from '../tasks/failed-export.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([Order]),
    TypeOrmModule.forFeature([TaskExecution]),
    forwardRef(() => LogisticsProxyModule),
    LogisticsUtilModule,
    OperationLogsModule,
    FailedExportModule,
  ],
  controllers: [OrdersController, PublicOrdersController],
  providers: [OrdersService],
  exports: [OrdersService],
})
export class OrdersModule {}
