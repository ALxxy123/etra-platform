import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ROLES } from '@etra/constants';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { BlogService } from './blog.service';
import {
  AuthorPostDto,
  CategoryBodyDto,
  CreateCommentDto,
  CreatePostDto,
  FeaturePostDto,
  ReviewPostBodyDto,
  UpdatePostDto,
} from './dto/blog.dto';

@ApiTags('blog')
@Controller('blog')
export class BlogController {
  constructor(private readonly blog: BlogService) {}

  // ───────────────────────────── القارئ ─────────────────────────────

  @Public()
  @Get('posts')
  list(
    @Query('page') page = '1',
    @Query('pageSize') pageSize = '10',
    @Query('categoryId') categoryId?: string,
    @Query('search') search?: string,
    @Query('authorId') authorId?: string,
    @Query('exclude') exclude?: string,
  ) {
    const uuid = (value?: string) =>
      value && /^[0-9a-f-]{36}$/i.test(value) ? value : undefined;
    return this.blog.listPublished(
      Number(page),
      Number(pageSize),
      uuid(categoryId),
      search,
      uuid(authorId),
      uuid(exclude),
    );
  }

  @Public()
  @Get('featured')
  featured() {
    return this.blog.featured();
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
  addComment(@CurrentUser('id') userId: string, @Body() dto: CreateCommentDto) {
    return this.blog.addComment(userId, dto);
  }

  // ───────────────────────────── الكاتب (المرشد) ─────────────────────────────

  @ApiBearerAuth()
  @Roles(ROLES.MENTOR)
  @Get('mine')
  mine(@CurrentUser('id') userId: string) {
    return this.blog.listMine(userId);
  }

  @ApiBearerAuth()
  @Roles(ROLES.MENTOR)
  @Get('mine/:id')
  mineOne(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.blog.getMine(userId, id);
  }

  @ApiBearerAuth()
  @Roles(ROLES.MENTOR)
  @Post('mine')
  createMine(@CurrentUser('id') userId: string, @Body() dto: AuthorPostDto) {
    return this.blog.createMine(userId, dto);
  }

  @ApiBearerAuth()
  @Roles(ROLES.MENTOR)
  @Put('mine/:id')
  updateMine(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AuthorPostDto,
  ) {
    return this.blog.updateMine(userId, id, dto);
  }

  @ApiBearerAuth()
  @Roles(ROLES.MENTOR)
  @Post('mine/:id/submit')
  submitMine(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.blog.submitMine(userId, id);
  }

  @ApiBearerAuth()
  @Roles(ROLES.MENTOR)
  @Post('mine/:id/withdraw')
  withdrawMine(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.blog.withdrawMine(userId, id);
  }

  @ApiBearerAuth()
  @Roles(ROLES.MENTOR)
  @Delete('mine/:id/revision')
  discardRevision(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.blog.discardRevision(userId, id);
  }

  @ApiBearerAuth()
  @Roles(ROLES.MENTOR)
  @Delete('mine/:id')
  deleteMine(@CurrentUser('id') userId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.blog.deleteMine(userId, id);
  }

  // ───────────────────────────── الأدمن ─────────────────────────────

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Get('admin/posts')
  adminPosts() {
    return this.blog.listAllForAdmin();
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Get('admin/posts/:id')
  adminPost(@Param('id', ParseUUIDPipe) id: string) {
    return this.blog.getForAdmin(id);
  }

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
  @Roles(ROLES.ADMIN)
  @Post('admin/posts/:id/review')
  review(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewPostBodyDto,
    @CurrentUser('id') adminId: string,
  ) {
    return this.blog.reviewPost(id, dto, adminId);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Patch('admin/posts/:id/featured')
  feature(@Param('id', ParseUUIDPipe) id: string, @Body() dto: FeaturePostDto) {
    return this.blog.setFeatured(id, dto.featured);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Post('admin/categories')
  createCategory(@Body() dto: CategoryBodyDto) {
    return this.blog.createCategory(dto);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Patch('admin/categories/:id')
  updateCategory(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CategoryBodyDto) {
    return this.blog.updateCategory(id, dto);
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Delete('admin/categories/:id')
  deleteCategory(@Param('id', ParseUUIDPipe) id: string) {
    return this.blog.deleteCategory(id);
  }

  /**
   * التعليقات المنتظرة للأدمن.
   *
   * بلا هذه النقطة كان `approve` أدناه **غير قابل للوصول**: `listComments`
   * تعيد المعتمَدة وحدها، فلا شاشة تعرض معرّف تعليق منتظر.
   */
  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Get('admin/comments')
  pendingComments() {
    return this.blog.listPendingComments();
  }

  @ApiBearerAuth()
  @Roles(ROLES.ADMIN)
  @Patch('comments/:id/approve')
  approve(@Param('id', ParseUUIDPipe) id: string) {
    return this.blog.approveComment(id);
  }
}
