import {
  Body,
  ConflictException,
  Controller,
  Get,
  HttpStatus,
  NotFoundException,
  Param,
  Post,
  Res,
  ServiceUnavailableException,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  BillerDisabledError,
  BillerNotFoundError,
  CatalogValidationError,
} from '../../biller-catalog';
import { BillerError } from '../../biller-integration';
import {
  CurrentUser,
  DomainError,
  ErrorCode,
  Roles,
  RolesGuard,
  type AuthenticatedIdentity,
} from '../../../shared';
import { IdempotencyConflictError } from '../domain/idempotency';
import { PayBillService } from '../application/pay-bill.service';
import { PaymentNotFoundError } from '../application/payment-state.service';
import { PayBillDto } from './dto/pay-bill.dto';
import {
  PaymentResponseDto,
  toPaymentResponseDto,
} from './dto/payment-response.dto';

@Controller('payments')
@UseGuards(RolesGuard)
export class PaymentsController {
  constructor(private readonly payBillService: PayBillService) {}

  @Post()
  @Roles('customer', 'agent')
  async payBill(
    @Body() dto: PayBillDto,
    @CurrentUser() actor: AuthenticatedIdentity,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PaymentResponseDto> {
    try {
      const result = await this.payBillService.payBill(actor, dto);
      res.status(result.httpStatus);
      return toPaymentResponseDto(result);
    } catch (error: unknown) {
      throw mapPaymentError(error);
    }
  }

  @Get(':reference')
  @Roles('customer', 'agent', 'support', 'admin')
  async getByReference(
    @Param('reference') reference: string,
    @CurrentUser() actor: AuthenticatedIdentity,
  ): Promise<PaymentResponseDto> {
    try {
      const found = await this.payBillService.getPaymentByReference(
        actor,
        reference,
      );
      return toPaymentResponseDto(found);
    } catch (error: unknown) {
      throw mapPaymentError(error);
    }
  }
}

function mapPaymentError(error: unknown): Error {
  if (error instanceof IdempotencyConflictError) {
    return new ConflictException({
      statusCode: HttpStatus.CONFLICT,
      code: error.code,
      message: error.message,
    });
  }
  if (error instanceof PaymentNotFoundError || error instanceof BillerNotFoundError) {
    return new NotFoundException(error.message);
  }
  if (error instanceof BillerDisabledError) {
    return new ServiceUnavailableException({
      statusCode: HttpStatus.SERVICE_UNAVAILABLE,
      code: ErrorCode.BILLER_UNAVAILABLE,
      message: error.message,
    });
  }
  if (error instanceof BillerError) {
    return new ServiceUnavailableException({
      statusCode: HttpStatus.SERVICE_UNAVAILABLE,
      code: error.code,
      message: error.message,
    });
  }
  if (error instanceof CatalogValidationError) {
    return new UnprocessableEntityException({
      statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
      message: error.message,
    });
  }
  if (error instanceof DomainError) {
    return new UnprocessableEntityException({
      statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
      code: error.code,
      message: error.message,
    });
  }
  if (error instanceof Error) {
    return error;
  }
  return new Error(String(error));
}
