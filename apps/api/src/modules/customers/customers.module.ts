import { Module } from '@nestjs/common';
import { CatalogController, CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';

@Module({
  controllers: [CustomersController, CatalogController],
  providers: [CustomersService],
  exports: [CustomersService],
})
export class CustomersModule {}
