import { Module } from '@nestjs/common';
import { CategoriesController } from './categories.controller';
import { CategoriesService } from './categories.service';
import { CATEGORIES_REPOSITORY } from './categories.repository';
import { PrismaCategoriesRepository } from './categories.prisma.repository';

@Module({
  controllers: [CategoriesController],
  providers: [
    CategoriesService,
    { provide: CATEGORIES_REPOSITORY, useClass: PrismaCategoriesRepository },
  ],
  exports: [CategoriesService],
})
export class CategoriesModule {}
