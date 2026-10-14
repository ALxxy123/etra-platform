import { createZodDto } from "nestjs-zod";
import {
  createTicketSchema,
  listTicketsQuerySchema,
  replyTicketSchema,
  updateTicketSchema,
  supportRequesterPageSchema,
} from "@etra/validators";

export class CreateTicketDto extends createZodDto(createTicketSchema) {}
export class ReplyTicketDto extends createZodDto(replyTicketSchema) {}
export class UpdateTicketDto extends createZodDto(updateTicketSchema) {}
export class ListTicketsQueryDto extends createZodDto(listTicketsQuerySchema) {}
export class SupportRequesterPageDto extends createZodDto(
  supportRequesterPageSchema,
) {}
