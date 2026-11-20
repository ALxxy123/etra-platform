import { Body, Controller, DefaultValuePipe, Delete, Get, Param, ParseIntPipe, ParseUUIDPipe, Post, Query, BadRequestException, Header } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { BootcampSeatOrdersService } from './bootcamp-seat-orders.service';

class CreateSeatOrderDto extends createZodDto(z.strictObject({
  courseId: z.uuid(),
  requestId: z.uuid(),
  quantity: z.number().int().min(1).max(20),
  organization: z.string().trim().max(120).optional(),
  gift: z.strictObject({
    email: z.string().trim().max(254).pipe(z.email()),
    message: z.string().trim().max(280).optional(),
  }).optional(),
  giftViaInvite: z.literal(true).optional(),
  expectedTotalMinor: z.string().regex(/^[1-9]\d{0,9}$/),
})) {}

class InviteSeatDto extends createZodDto(z.strictObject({
  email: z.string().trim().max(254).pipe(z.email()),
})) {}

class ClaimSeatDto extends createZodDto(z.strictObject({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
})) {}

@ApiTags('bootcamp-seat-orders')
@ApiBearerAuth()
@Roles('STUDENT')
@Controller('bootcamp-seat-orders')
export class BootcampSeatOrdersController {
  constructor(private readonly orders: BootcampSeatOrdersService) {}

  @Get('availability')
  @Public()
  @Roles()
  @Header('Cache-Control', 'no-store')
  availability() { return this.orders.availability(); }

  @Get('quote/:courseId')
  @Public()
  @Roles()
  @Header('Cache-Control', 'no-store')
  quote(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Query('quantity', new DefaultValuePipe(1), ParseIntPipe) quantity: number,
  ) {
    if (quantity < 1 || quantity > 20) throw new BadRequestException('الكمية يجب أن تكون بين مقعد واحد و٢٠ مقعدًا.');
    return this.orders.quote(courseId, quantity);
  }

  @Get()
  @Header('Cache-Control', 'no-store')
  list(@CurrentUser('id') id: string) { return this.orders.list(id); }

  @Get(':orderId')
  @Header('Cache-Control', 'no-store')
  detail(@CurrentUser('id') id: string, @Param('orderId', ParseUUIDPipe) orderId: string) {
    return this.orders.detail(id, orderId);
  }

  @Post()
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @Header('Cache-Control', 'no-store')
  create(@CurrentUser('id') id: string, @Body() body: CreateSeatOrderDto) {
    return this.orders.create(id, body);
  }

  @Post('claim')
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Header('Cache-Control', 'no-store')
  claim(@CurrentUser('id') id: string, @Body() body: ClaimSeatDto) {
    return this.orders.claim(id, body.token);
  }

  @Post(':orderId/invites')
  @Throttle({ default: { ttl: 60_000, limit: 25 } })
  @Header('Cache-Control', 'no-store')
  invite(
    @CurrentUser('id') id: string, @Param('orderId', ParseUUIDPipe) orderId: string, @Body() body: InviteSeatDto,
  ) {
    return this.orders.invite(id, orderId, body.email);
  }

  @Delete(':orderId/invites/:inviteId')
  cancelInvite(
    @CurrentUser('id') id: string,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Param('inviteId', ParseUUIDPipe) inviteId: string,
  ) {
    return this.orders.cancelInvite(id, orderId, inviteId);
  }
}
