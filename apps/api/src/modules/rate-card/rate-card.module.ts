import { Module } from '@nestjs/common';
import { RateCardController } from './rate-card.controller';
import { RateCardService } from './rate-card.service';

@Module({
  controllers: [RateCardController],
  providers: [RateCardService],
})
export class RateCardModule {}
