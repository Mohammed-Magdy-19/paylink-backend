import {
  ConflictException,
  Controller,
  Body,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  CurrentUser,
  Roles,
  RolesGuard,
  type AuthenticatedIdentity,
} from '../../../shared';
import {
  AccountConflictError,
  AccountNotFoundError,
} from '../domain/account';
import { AccountsService } from '../application/accounts.service';
import {
  BlockAccountDto,
  UnblockAccountDto,
  UpgradeAccountDto,
} from './account-action.dto';
import { RegisterCustomerDto } from './register-customer.dto';

@Controller('accounts')
@UseGuards(RolesGuard)
export class AccountsController {
  constructor(private readonly accounts: AccountsService) {}

  @Post()
  async registerCustomer(
    @Body() dto: RegisterCustomerDto,
  ): Promise<Awaited<ReturnType<AccountsService['registerCustomer']>>> {
    try {
      return await this.accounts.registerCustomer(dto);
    } catch (error: unknown) {
      throw mapAccountError(error);
    }
  }

  @Patch(':accountId/upgrade')
  @Roles('admin', 'support')
  async upgrade(
    @Param('accountId', new ParseUUIDPipe()) accountId: string,
    @Body() dto: UpgradeAccountDto,
    @CurrentUser() actor: AuthenticatedIdentity,
  ): Promise<Awaited<ReturnType<AccountsService['upgrade']>>> {
    try {
      return await this.accounts.upgrade(
        accountId,
        actor.accountId,
        dto.reason,
        actor.role,
      );
    } catch (error: unknown) {
      throw mapAccountError(error);
    }
  }

  @Patch(':accountId/block')
  @Roles('admin', 'support')
  async block(
    @Param('accountId', new ParseUUIDPipe()) accountId: string,
    @Body() dto: BlockAccountDto,
    @CurrentUser() actor: AuthenticatedIdentity,
  ): Promise<Awaited<ReturnType<AccountsService['block']>>> {
    try {
      return await this.accounts.block(
        accountId,
        actor.accountId,
        dto.reason,
        actor.role,
      );
    } catch (error: unknown) {
      throw mapAccountError(error);
    }
  }

  @Patch(':accountId/unblock')
  @Roles('admin', 'support')
  async unblock(
    @Param('accountId', new ParseUUIDPipe()) accountId: string,
    @Body() dto: UnblockAccountDto,
    @CurrentUser() actor: AuthenticatedIdentity,
  ): Promise<Awaited<ReturnType<AccountsService['unblock']>>> {
    try {
      return await this.accounts.unblock(
        accountId,
        actor.accountId,
        dto.reason,
        actor.role,
      );
    } catch (error: unknown) {
      throw mapAccountError(error);
    }
  }
}

function mapAccountError(error: unknown): Error {
  if (error instanceof AccountNotFoundError) {
    return new NotFoundException(error.message);
  }
  if (error instanceof AccountConflictError) {
    return new ConflictException({
      code: error.code,
      message: error.message,
    });
  }
  if (error instanceof Error) {
    return error;
  }
  return new Error(String(error));
}
