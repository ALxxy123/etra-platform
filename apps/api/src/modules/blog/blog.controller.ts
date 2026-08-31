import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ROLES } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { BlogService } from './blog.service';
import {
  CreateCommentDto,
  CreatePostDto,
  UpdatePostDto,
} from './dto/blog.dto';

@ApiTags('blog')
@Controller('blog')
export class BlogController {
  constructor(private readonly blog: BlogService) {}

  @Public()
  @Get('posts')
  list(
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '10',
    @Query('categoryId') categoryId?: string,
    @Query('search') search?: string,
  ) {
    return this.blog.listPublished(
      Number(page),
      Number(pageSize),
      categoryId,
      search,
    );
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Get('admin/posts')
  adminPosts() {
    return this.blog.listAllForAdmin();
  }

  @Public()
  @Get('categories')
  categories() {
    return this.blog.listCategories();
  }

  @Public()
  @Get('posts/:slug')
  detail(@Param('slug') slug: string) {
    return this.blog.getBySlug(slug);
  }

  @Public()
  @Get('posts/:id/comments')
  comments(@Param('id', ParseUUIDPipe) id: string) {
    return this.blog.listComments(id);
  }

  @ApiBearerAuth()
  @Post('comments')
  addComment(
    @CurrentUser('id') userId: string,
    @Body() dto: CreateCommentDto,
  ) {
    return this.blog.addComment(userId, dto);
  }

  // ---- Admin ----
  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Post('posts')
  create(@CurrentUser('id') userId: string, @Body() dto: CreatePostDto) {
    return this.blog.createPost(userId, dto);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Patch('posts/:id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePostDto) {
    return this.blog.updatePost(id, dto);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Delete('posts/:id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.blog.deletePost(id);
  }

  @ApiBearerAuth()
  /**
   * التعليقات المنتظرة للأدمن.
   *
   * بلا هذه النقطة كان `approve` أدناه **غير قابل للوصول**: `listComments`
   * تعيد المعتمَدة وحدها، فلا شاشة تعرض معرّف تعليق منتظر. تعليق يُكتب ولا
   * يراه أحد ولا يُعتمد أبداً.
   */
  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Get('admin/comments')
  pendingComments() {
    return this.blog.listPendingComments();
  }

  @Roles(ROLES.ADMIN)
  @Patch('comments/:id/approve')
  approve(@Param('id', ParseUUIDPipe) id: string) {
    return this.blog.approveComment(id);
  }
}
