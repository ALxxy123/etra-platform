import { Module } from '@nestjs/common';
import { GuidanceContentAssetsController } from './content-assets.controller';
import { GuidanceContentAssetsService } from './content-assets.service';

@Module({ controllers: [GuidanceContentAssetsController], providers: [GuidanceContentAssetsService] })
export class GuidanceContentAssetsModule {}
