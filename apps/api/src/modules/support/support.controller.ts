import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ROLES } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { SupportService } from './support.service';
import {
  CreateTicketDto,
  ListTicketsQueryDto,
  ReplyTicketDto,
  UpdateTicketDto,
} from './dto/support.dto';

@ApiTags('support')
@ApiBearerAuth()
@Controller('support')
export class SupportController {
  constructor(private readonly support: SupportService) {}

  /** حدّ منخفض: التذاكر تُنشئ إشعارات لكل الأدمن، فالإغراق مكلف. */
  @Throttle({ default: { ttl: 3_600_000, limit: 10 } })
  @Post('tickets')
  create(@CurrentUser('id') userId: string, @Body() dto: CreateTicketDto) {
    return this.support.createTicket(userId, dto);
  }

  @Get('tickets/mine')
  mine(@CurrentUser('id') userId: string) {
    return this.support.listMine(userId);
  }

  @Get('tickets/:id')
  get(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') userId: string,
    @CurrentUser('role') role: string,
  ) {
    return this.support.getTicket(id, userId, role);
  }

  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @Post('tickets/:id/messages')
  reply(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') userId: string,
    @CurrentUser('role') role: string,
    @Body() dto: ReplyTicketDto,
  ) {
    return this.support.reply(id, userId, role, dto);
  }

  @Roles(ROLES.ADMIN)
  @Get('admin/tickets')
  list(@Query() query: ListTicketsQueryDto) {
    return this.support.listForAdmin(query);
  }

  @Roles(ROLES.ADMIN)
  @Get('admin/summary')
  summary() {
    return this.support.adminSummary();
  }

  @Roles(ROLES.ADMIN)
  @Patch('admin/tickets/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateTicketDto,
  ) {
    return this.support.updateTicket(id, dto);
  }
}
