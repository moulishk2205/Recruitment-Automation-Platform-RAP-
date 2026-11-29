import { Body, Controller, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, RequirePermissions } from '@rap/auth';
import type { AuthenticatedUser } from '@rap/auth';
import { Permission } from '@rap/shared';
import { CreateUserDto } from './dto/create-user.dto';
import { ListUsersQueryDto } from './dto/list-users.query.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { AssignRolesDto } from './dto/assign-roles.dto';
import { UsersService } from './users.service';

@ApiTags('users')
@ApiBearerAuth('access-token')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Post()
  @RequirePermissions(Permission.USER_MANAGE)
  @ApiOperation({ summary: 'Create a user' })
  create(@Body() dto: CreateUserDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.users.create(dto, actor);
  }

  @Get()
  @RequirePermissions(Permission.USER_READ)
  @ApiOperation({ summary: 'List users (paginated; bare array + X-Total-* headers)' })
  list(@Query() query: ListUsersQueryDto) {
    return this.users.list(query);
  }

  @Get(':id')
  @RequirePermissions(Permission.USER_READ)
  @ApiOperation({ summary: 'Get a user by id' })
  getById(@Param('id') id: string) {
    return this.users.getById(id);
  }

  @Patch(':id')
  @RequirePermissions(Permission.USER_MANAGE)
  @ApiOperation({ summary: 'Update a user profile' })
  update(@Param('id') id: string, @Body() dto: UpdateUserDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.users.updateProfile(id, dto, actor);
  }

  @Post(':id/activate')
  @RequirePermissions(Permission.USER_MANAGE)
  @ApiOperation({ summary: 'Activate a user account' })
  activate(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.users.setStatus(id, true, actor);
  }

  @Post(':id/deactivate')
  @RequirePermissions(Permission.USER_MANAGE)
  @ApiOperation({ summary: 'Deactivate a user account' })
  deactivate(@Param('id') id: string, @CurrentUser() actor: AuthenticatedUser) {
    return this.users.setStatus(id, false, actor);
  }

  @Put(':id/roles')
  @RequirePermissions(Permission.ROLE_MANAGE)
  @ApiOperation({ summary: 'Assign roles to a user' })
  assignRoles(@Param('id') id: string, @Body() dto: AssignRolesDto, @CurrentUser() actor: AuthenticatedUser) {
    return this.users.assignRoles(id, dto.roles, actor);
  }
}
