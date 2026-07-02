import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator';
import { SearchService } from './search.service';

@ApiTags('search')
@Controller('search')
export class SearchController {
  constructor(private readonly search: SearchService) {}

  @Public()
  @Get()
  searchCourses(@Query('q') q?: string) {
    if (!q || q.trim().length < 2) {
      throw new BadRequestException('أدخل كلمة بحث من حرفين على الأقل');
    }
    return this.search.searchCourses(q.trim());
  }
}
