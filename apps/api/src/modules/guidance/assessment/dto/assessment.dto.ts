import { createZodDto } from 'nestjs-zod';
import {
  answerGuidanceQuestionSchema,
  chooseGuidanceTrackSchema,
  startGuidanceAssessmentSchema,
} from '@etra/validators';

export class StartGuidanceAssessmentDto extends createZodDto(startGuidanceAssessmentSchema) {}
export class AnswerGuidanceQuestionDto extends createZodDto(answerGuidanceQuestionSchema) {}
export class ChooseGuidanceTrackDto extends createZodDto(chooseGuidanceTrackSchema) {}
