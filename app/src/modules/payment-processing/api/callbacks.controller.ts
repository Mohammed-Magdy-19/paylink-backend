import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Post,
  UnprocessableEntityException,
} from '@nestjs/common';
import { DomainError } from '../../../shared';
import { PaymentNotFoundError } from '../application/payment-state.service';
import { TopUpNetCallbackService } from '../application/topupnet-callback.service';
import { TopUpNetCallbackDto } from './dto/topupnet-callback.dto';

// TopUpNet calls this endpoint asynchronously (docs/design/billers/topupnet.md
// section 2.2). It is not behind the customer gateway guard.
@Controller('callbacks/billers')
export class CallbacksController {
  constructor(
    private readonly topUpNetCallbackService: TopUpNetCallbackService,
  ) {}

  @Post('topupnet')
  @HttpCode(HttpStatus.OK)
  async topUpNetCallback(
    @Body() dto: TopUpNetCallbackDto,
  ): Promise<{ received: true }> {
    try {
      await this.topUpNetCallbackService.handleCallback(dto);
      return { received: true };
    } catch (error: unknown) {
      if (error instanceof PaymentNotFoundError) {
        throw new NotFoundException(error.message);
      }
      if (error instanceof DomainError) {
        throw new UnprocessableEntityException({
          statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
          code: error.code,
          message: error.message,
        });
      }
      throw error;
    }
  }
}
