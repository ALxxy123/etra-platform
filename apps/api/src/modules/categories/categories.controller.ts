import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ROLES } from '@etra/constants';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { CategoriesService } from './categories.service';
import {
  CreateCourseCategoryDto,
  UpdateCourseCategoryDto,
} from './dto/category.dto';

@ApiTags('categories')
@ApiBearerAuth()
@Controller('categories')
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  /** عام: الكتالوج يعرض المجالات للزائر قبل تسجيل الدخول. */
  @Public()
  @Get()
  list() {
    return this.categories.list();
  }

  @Roles(ROLES.ADMIN)
  @Post('admin')
  create(@Body() dto: CreateCourseCategoryDto) {
    return this.categories.create(dto);
  }

  @Roles(ROLES.ADMIN)
  @Patch('admin/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCourseCategoryDto,
  ) {
    return this.categories.update(id, dto);
  }

  @Roles(ROLES.ADMIN)
  @Delete('admin/:id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.categories.remove(id);
  }
}
