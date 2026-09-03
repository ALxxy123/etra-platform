import { createZodDto } from 'nestjs-zod';
import {
  createSuggestionSchema,
  listSuggestionsQuerySchema,
  updateSuggestionSchema,
} from '@etra/validators';

export class CreateSuggestionDto extends createZodDto(createSuggestionSchema) {}
export class UpdateSuggestionDto extends createZodDto(updateSuggestionSchema) {}
export class ListSuggestionsQueryDto extends createZodDto(
  listSuggestionsQuerySchema,
) {}
