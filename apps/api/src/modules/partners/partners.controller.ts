import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ROLES } from '@etra/constants';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { CreatePartnerDto, UpdatePartnerDto } from './dto/partner.dto';
import { PartnersService } from './partners.service';

/**
 * شركاء المعسكرات.
 *
 * `admin` قبل `:slug` لأن Nest يطابق بالترتيب: لو سبق `:slug` لابتلع
 * `/partners/admin` وردّ «الشريك غير موجود».
 */
@ApiTags('partners')
@Controller('partners')
export class PartnersController {
  constructor(private readonly partners: PartnersService) {}

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Get('admin')
  listAll() {
    return this.partners.listAll();
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Post()
  create(@Body() dto: CreatePartnerDto) {
    return this.partners.create(dto);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePartnerDto) {
    return this.partners.update(id, dto);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Post(':id/archive')
  @HttpCode(HttpStatus.OK)
  archive(@Param('id', ParseUUIDPipe) id: string) {
    return this.partners.archive(id);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Post(':id/unarchive')
  @HttpCode(HttpStatus.OK)
  unarchive(@Param('id', ParseUUIDPipe) id: string) {
    return this.partners.unarchive(id);
  }

  /** الشركاء المنشورون — لشريط الرئيسية وصفحة «شركاء إترا». */
  @Public()
  @Get()
  listPublished() {
    return this.partners.listPublished();
  }

  /** صفحة الشريك العامة ومعسكراته المنشورة — عامة ليفهرسها قوقل. */
  @Public()
  @Get(':slug')
  getPublicPage(@Param('slug') slug: string) {
    return this.partners.getPublicPage(slug);
  }
}
