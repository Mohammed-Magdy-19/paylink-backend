import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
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
import { PaymentNotFoundError } from '../application/payment-state.service';
import type { RefundRequestRecord } from '../application/ports/refund-request.repository.port';
import {
  RefundRequestNotFoundError,
  SupportPaymentsService,
  type SupportPaymentHistoryResult,
} from '../application/support-payments.service';
import {
  CreateRefundRequestDto,
  ReviewRefundRequestDto,
} from './dto/refund-request.dto';

@Controller()
@UseGuards(RolesGuard)
export class SupportPaymentsController {
  constructor(private readonly supportPayments: SupportPaymentsService) {}

  @Get('support/payments/:reference')
  @Roles('support', 'admin')
  async searchByReference(
    @Param('reference') reference: string,
  ): Promise<SupportPaymentHistoryResult> {
    try {
      return await this.supportPayments.searchByReference(reference);
    } catch (error: unknown) {
      throw mapSupportError(error);
    }
  }

  @Post('payments/:reference/refund-requests')
  @Roles('customer')
  @HttpCode(HttpStatus.CREATED)
  async requestRefund(
    @Param('reference') reference: string,
    @Body() dto: CreateRefundRequestDto,
    @CurrentUser() actor: AuthenticatedIdentity,
  ): Promise<RefundRequestRecord> {
    try {
      return await this.supportPayments.requestRefund(
        actor,
        reference,
        dto.reason,
      );
    } catch (error: unknown) {
      throw mapSupportError(error);
    }
  }

  @Patch('refund-requests/:id/approve')
  @Roles('support', 'admin')
  async approveRefund(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ReviewRefundRequestDto,
    @CurrentUser() actor: AuthenticatedIdentity,
  ): Promise<RefundRequestRecord> {
    try {
      return await this.supportPayments.approveRefund(actor, id, dto.reason);
    } catch (error: unknown) {
      throw mapSupportError(error);
    }
  }

  @Patch('refund-requests/:id/reject')
  @Roles('support', 'admin')
  async rejectRefund(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ReviewRefundRequestDto,
    @CurrentUser() actor: AuthenticatedIdentity,
  ): Promise<RefundRequestRecord> {
    try {
      return await this.supportPayments.rejectRefund(actor, id, dto.reason);
    } catch (error: unknown) {
      throw mapSupportError(error);
    }
  }
}

function mapSupportError(error: unknown): Error {
  if (
    error instanceof PaymentNotFoundError ||
    error instanceof RefundRequestNotFoundError
  ) {
    return new NotFoundException(error.message);
  }
  if (error instanceof Error) {
    return error;
  }
  return new Error(String(error));
}
