import {
  Body,
  Controller,
  DefaultValuePipe,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { PERMISSIONS } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { AccessGrantsService } from './access-grants.service';
import { GrantAccessDto } from './dto/access-grant.dto';

@ApiTags('access-grants')
@ApiBearerAuth()
@Controller('access-grants')
export class AccessGrantsController {
  constructor(private readonly grants: AccessGrantsService) {}

  /** منح مقعد مجاني — الأدمن وحده يملك `access:grant`. */
  @Permissions(PERMISSIONS.ACCESS_GRANT)
  @Post('admin')
  grant(@Body() dto: GrantAccessDto, @CurrentUser('id') actorId: string) {
    return this.grants.grant(
      {
        studentId: dto.studentId,
        courseId: dto.courseId,
        reason: dto.reason,
        note: dto.note,
      },
      actorId,
    );
  }

  /**
   * الدفتر مفتوح لـ`finance:read`: المالية لا تمنح، لكنها **تحتاج أن ترى** ما
   * وُهب وبكم — وإلّا صار في المنصة وصولٌ لا يفسّره أي قيد في دفاترها.
   */
  @Permissions(PERMISSIONS.FINANCE_READ)
  @Get('admin')
  list(
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page: number,
    @Query('pageSize', new DefaultValuePipe(50), ParseIntPipe) pageSize: number,
  ) {
    return this.grants.list({ page, pageSize });
  }

  @Permissions(PERMISSIONS.ACCESS_GRANT)
  @Delete('admin/:id')
  revoke(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') actorId: string,
  ) {
    return this.grants.revoke(id, actorId);
  }
}
