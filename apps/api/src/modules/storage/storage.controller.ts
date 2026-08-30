import { Body, Controller, Get, Param, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ROLES } from "@etra/constants";
import type { AuthUser } from "@etra/types";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { StorageService } from "./storage.service";
import {
  CreateFileUploadDto,
  CreateProductImageUploadDto,
  CreateVideoUploadDto,
  FinalizeProductImageUploadDto,
} from "./dto/storage.dto";

@ApiTags("storage")
@ApiBearerAuth()
@Controller("storage")
export class StorageController {
  constructor(private readonly storage: StorageService) {}

  @Get("video/:id/playback")
  playback(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.storage.getVideoPlaybackUrl(id, user);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Post("video/upload")
  videoUpload(@Body() dto: CreateVideoUploadDto) {
    return this.storage.createVideoUpload(dto.title);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Post("file/upload")
  fileUpload(@Body() dto: CreateFileUploadDto) {
    return this.storage.createFileUpload(dto.fileName, dto.contentType);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Post("product-image/upload")
  productImageUpload(@Body() dto: CreateProductImageUploadDto) {
    return this.storage.createProductImageUpload(
      dto.fileName,
      dto.contentType,
      dto.fileSize,
    );
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Post("product-image/finalize")
  productImageFinalize(@Body() dto: FinalizeProductImageUploadDto) {
    return this.storage.finalizeProductImageUpload(dto.key);
  }
}
