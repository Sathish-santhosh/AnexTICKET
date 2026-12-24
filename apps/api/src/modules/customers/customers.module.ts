import { Module } from '@nestjs/common';
import { CatalogController, CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';
import { DeviceImportService } from './device-import/device-import.service';

@Module({
  controllers: [CustomersController, CatalogController],
  providers: [CustomersService, DeviceImportService],
  exports: [CustomersService],
})
export class CustomersModule {}
