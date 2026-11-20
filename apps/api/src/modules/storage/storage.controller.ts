import { Body, Controller, Get, Param, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { ROLES } from "@etra/constants";
import type { AuthUser } from "@etra/types";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Roles } from "../../common/decorators/roles.decorator";
import { StorageService } from "./storage.service";
import {
  CreateFileUploadDto,
  CreateImageUploadDto,
  CreateProductImageUploadDto,
  CreateVideoUploadDto,
  FinalizeImageUploadDto,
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
    return this.storage.createFileUpload(dto.fileName, dto.contentType, dto.fileSize);
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Post("product-image/upload")
  productImageUpload(
    @Body() dto: CreateProductImageUploadDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.storage.createImageUpload(
      "product-images",
      user,
      dto.fileName,
      dto.contentType,
      dto.fileSize,
    );
  }

  @Roles(ROLES.ADMIN, ROLES.MENTOR)
  @Post("product-image/finalize")
  productImageFinalize(
    @Body() dto: FinalizeProductImageUploadDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.storage.finalizeImageUpload("product-images", user, dto.key);
  }

  /*
   * مسار صور عام بالغرض.
   *
   * بلا `@Roles`: الصلاحية تختلف بالغرض لا بالمسار — صورة الحساب لكل
   * مستخدم مصادَق، وأيقونة الوسام للأدمن وحده، والغلاف للأدمن والمرشد.
   * `StorageService.assertMayUpload` هو الحارس، وهو يعمل في الرفع
   * والاعتماد معاً فلا يُعتمد مفتاحٌ رُفع بتذكرة مسروقة.
   */
  @Post("image/upload")
  imageUpload(@Body() dto: CreateImageUploadDto, @CurrentUser() user: AuthUser) {
    return this.storage.createImageUpload(
      dto.purpose,
      user,
      dto.fileName,
      dto.contentType,
      dto.fileSize,
    );
  }

  @Post("image/finalize")
  imageFinalize(
    @Body() dto: FinalizeImageUploadDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.storage.finalizeImageUpload(dto.purpose, user, dto.key);
  }
}
