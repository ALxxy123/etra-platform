import { BadRequestException, Controller, DefaultValuePipe, Get, Param, ParseIntPipe, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ROLES } from '@etra/constants';
import { Roles } from '../../common/decorators/roles.decorator';
import { BootcampFunnelService } from './bootcamp-funnel.service';

@ApiTags('bootcamp-funnel')
@ApiBearerAuth()
@Roles(ROLES.ADMIN)
@Controller('courses/bootcamps/admin/:courseId/funnel')
export class BootcampFunnelController {
  constructor(private readonly funnel: BootcampFunnelService) {}

  @Get()
  report(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Query('days', new DefaultValuePipe(30), ParseIntPipe) days: number,
  ) {
    if (days !== 7 && days !== 30 && days !== 90) throw new BadRequestException('فترة التقرير غير مدعومة.');
    return this.funnel.funnel(courseId, days);
  }
}
