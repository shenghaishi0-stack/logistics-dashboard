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
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import { OrdersService } from '../services/orders.service';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { Order } from '../entities/order.entity';
import { UpdateOrderDto } from '../dto/update-order.dto';
import { UpdateStatusDto } from '../dto/update-status.dto';
import { LogisticsQueryService } from '../../logistics-proxy/services/logistics-query.service';
import { FileInterceptor } from '@nestjs/platform-express';
import { OperationLogInterceptor } from '../../operation-logs/interceptors/operation-log.interceptor';

@Controller('orders')
@UseGuards(JwtAuthGuard)
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly logisticsQueryService: LogisticsQueryService,
  ) {}

  @Post()
  @UseInterceptors(OperationLogInterceptor)
  async create(@Body() createOrderDto: any) {
    const order = await this.ordersService.createOrder(createOrderDto);
    return { success: true, data: { order } };
  }

  @Get()
  async findAll(@Query() query) {
    console.log('OrdersController.findAll received query:', query);
    const result = await this.ordersService.getOrders(query);
    return { success: true, data: result };
  }

  @Get('export')
  async export(@Query() filters) {
    try {
      console.log('Export request received, filters:', filters);
      const orders = await this.ordersService.exportOrders(filters);
      console.log(`Export returning ${orders.length} orders`);
      return { success: true, data: { orders } };
    } catch (error) {
      console.error('Export error:', error);
      throw error;
    }
  }

  @Get('customers/pending-count')
  async getCustomersWithPendingCount() {
    const result = await this.ordersService.getCustomersWithPendingCount();
    return { success: true, data: result };
  }

  @Get('import-failed-orders')
  async getImportFailedOrders(@Query('taskId') taskId: string) {
    console.log(`[DEBUG] getImportFailedOrders called with taskId: ${taskId}, type: ${typeof taskId}`);
    try {
      if (!taskId) {
        return { success: false, message: 'taskId is required' };
      }
      const numericTaskId = Number(taskId);
      console.log(`[DEBUG] numericTaskId: ${numericTaskId}, isNaN: ${isNaN(numericTaskId)}`);
      if (isNaN(numericTaskId) || numericTaskId <= 0) {
        return { success: false, message: 'Invalid taskId format' };
      }
      const result = await this.ordersService.getFailedImportOrders(numericTaskId);
      return { success: true, data: result };
    } catch (error) {
      console.error('获取失败订单失败:', error);
      return { success: false, message: (error as Error).message };
    }
  }

  @Get(':id')
  async findOne(@Param('id') id: string) {
    const order = await this.ordersService.getOrderById(Number(id));
    return { success: true, data: { order } };
  }

  @Put(':id')
  @UseInterceptors(OperationLogInterceptor)
  async update(
    @Param('id') id: string,
    @Body() updateOrderDto: UpdateOrderDto,
  ) {
    const order = await this.ordersService.updateOrder(
      Number(id),
      updateOrderDto,
    );
    return { success: true, data: { order } };
  }

  @Put(':id/status')
  @UseInterceptors(OperationLogInterceptor)
  async updateStatus(
    @Param('id') id: string,
    @Body() updateStatusDto: UpdateStatusDto,
  ) {
    const order = await this.ordersService.updateOrderStatus(
      Number(id),
      updateStatusDto,
    );
    return { success: true, data: { order } };
  }

  @Put(':id/archive')
  @UseInterceptors(OperationLogInterceptor)
  async archive(@Param('id') id: string) {
    const order = await this.ordersService.archiveOrder(Number(id));
    return { success: true, data: { order } };
  }

  @Put(':id/restore')
  @UseInterceptors(OperationLogInterceptor)
  async restore(@Param('id') id: string) {
    const order = await this.ordersService.restoreOrder(Number(id));
    return { success: true, data: { order } };
  }

  @Delete(':id')
  @UseInterceptors(OperationLogInterceptor)
  async remove(@Param('id') id: string) {
    await this.ordersService.deleteOrder(Number(id));
    return { success: true, message: '订单删除成功' };
  }

  @Post('batch-delete')
  @UseGuards(JwtAuthGuard)
  async batchRemove(@Body() body: { ids: number[] }) {
    const { ids } = body;
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return { success: false, message: '请提供要删除的订单ID列表' };
    }

    const result = await this.ordersService.batchDeleteOrders(ids);
    return result;
  }

  @Post('batch-archive')
  @UseGuards(JwtAuthGuard)
  async batchArchive(@Body() body: { ids: number[] }) {
    const { ids } = body;
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return { success: false, message: '请提供要归档的订单ID列表' };
    }

    const result = await this.ordersService.batchArchiveOrders(ids);
    return result;
  }

  @Post('import')
  @UseInterceptors(OperationLogInterceptor)
  async import(@Body() body: { orders: any[] }) {
    const result = await this.ordersService.importOrders(body.orders);
    return { success: true, data: result };
  }

  @Get('export/:id')
  async exportSingle(@Param('id') id: string) {
    const order = await this.ordersService.exportSingleOrder(Number(id));
    return { success: true, data: { orders: [order] } };
  }

  @Post(':id/query-and-sync')
  async queryAndSync(@Param('id') id: string) {
    const order = await this.ordersService.getOrderById(Number(id));

    if (!order) {
      return { success: false, message: '订单不存在' };
    }

    const result = await this.logisticsQueryService.queryAndSync({
      orderNumber: order.order_number,
      carrier: order.carrier,
      receiverPhone: order.details?.phone,
    });

    return {
      success: true,
      data: result,
    };
  }

  @Post('import/file')
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: 10 * 1024 * 1024,
      },
    }),
    OperationLogInterceptor,
  )
  async importFromFile(@UploadedFile() file: any) {
    if (!file) {
      return { success: false, message: '未找到上传的文件' };
    }

    const result = await this.ordersService.importFromFile(file);
    return { success: true, data: result };
  }

  @Post(':id/remarks')
  @UseInterceptors(OperationLogInterceptor)
  async addRemark(
    @Param('id') id: string,
    @Body() body: { content: string; operator: string },
  ) {
    const order = await this.ordersService.addRemark(
      Number(id),
      body.content,
      body.operator,
    );
    return { success: true, data: { order } };
  }

  @Get(':id/remarks')
  async getRemarks(@Param('id') id: string) {
    const remarks = await this.ordersService.getRemarks(Number(id));
    return { success: true, data: { remarks } };
  }

  @Put(':id/remarks/:remarkId')
  @UseInterceptors(OperationLogInterceptor)
  async updateRemark(
    @Param('id') id: string,
    @Param('remarkId') remarkId: string,
    @Body() body: { content: string; operator: string },
  ) {
    const order = await this.ordersService.updateRemark(
      Number(id),
      remarkId,
      body.content,
      body.operator,
    );
    return { success: true, data: { order } };
  }

  @Delete(':id/remarks/:remarkId')
  @UseInterceptors(OperationLogInterceptor)
  async deleteRemark(
    @Param('id') id: string,
    @Param('remarkId') remarkId: string,
  ) {
    const order = await this.ordersService.deleteRemark(Number(id), remarkId);
    return { success: true, data: { order } };
  }
}
