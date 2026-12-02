import { Module } from '@nestjs/common';
import { RedisModule } from '../redis/redis.module';
import { JobsService } from './jobs.service';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Stake } from '../staking/entities/stake.entity';
import { Wallet } from '../entities/wallet.entity';
import { User } from '../entities/user.entity';
import { Claim } from '../claims/entities/claim.entity';
import { AggregationModule } from '../aggregation/aggregation.module';
import { BullModule } from '@nestjs/bullmq';
import { BullBoardModule } from '@bull-board/nestjs';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { JobsProcessor } from './jobs.processor';
import { SybilResistanceModule } from '../sybil-resistance/sybil-resistance.module';
import { JobsController } from './jobs.controller';
import { QueueName } from './jobs.types';
import { Notification } from '../notifications/entities/notification.entity';
import { DeliveryHistory } from '../notifications/entities/delivery-history.entity';
import { NotificationsRetentionService } from '../notifications/notifications-retention.service';

@Module({
  imports: [
    RedisModule,
    TypeOrmModule.forFeature([
      Stake,
      Wallet,
      Claim,
      User,
      Notification,
      DeliveryHistory,
    ]),
    AggregationModule,
    SybilResistanceModule,
    BullModule.registerQueue(
      { name: QueueName.DEFAULT },
      { name: QueueName.NOTIFICATIONS },
      { name: QueueName.BLOCKCHAIN },
      { name: QueueName.ANALYTICS },
    ),
    BullBoardModule.forFeature({
      name: QueueName.DEFAULT,
      adapter: BullMQAdapter,
    }),
  ],
  providers: [JobsService, JobsProcessor, NotificationsRetentionService],
  controllers: [JobsController],
  exports: [JobsService, BullModule],
})
export class JobsModule {}
