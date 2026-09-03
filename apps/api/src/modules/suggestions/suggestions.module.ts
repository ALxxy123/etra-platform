import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { SuggestionsController } from './suggestions.controller';
import { SuggestionsService } from './suggestions.service';
import { SUGGESTIONS_REPOSITORY } from './suggestions.repository';
import { PrismaSuggestionsRepository } from './suggestions.prisma.repository';

@Module({
  imports: [NotificationsModule],
  controllers: [SuggestionsController],
  providers: [
    SuggestionsService,
    { provide: SUGGESTIONS_REPOSITORY, useClass: PrismaSuggestionsRepository },
  ],
  exports: [SuggestionsService],
})
export class SuggestionsModule {}
