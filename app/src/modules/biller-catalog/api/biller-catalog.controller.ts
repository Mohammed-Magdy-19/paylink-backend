import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import { Roles, RolesGuard } from '../../../shared';
import { BillerCatalogService } from '../application/biller-catalog.service';
import {
  BillerDisabledError,
  BillerNotFoundError,
  DuplicateBillerCodeError,
  InvalidFieldDefinitionError,
  InvalidServiceAmountRangeError,
} from '../domain/biller-catalog.errors';
import {
  BillerResponseDto,
  BillerServiceResponseDto,
  toBillerResponseDto,
  toBillerServiceResponseDto,
} from './dto/biller-response.dto';
import { CreateBillerDto } from './dto/create-biller.dto';
import { UpdateBillerDto } from './dto/update-biller.dto';

@Controller('billers')
@UseGuards(RolesGuard)
export class BillerCatalogController {
  constructor(private readonly catalogService: BillerCatalogService) {}

  @Get()
  async listBillers(
    @Query('serviceType') serviceType?: string,
  ): Promise<readonly BillerResponseDto[]> {
    const billers = await this.catalogService.listBillers(serviceType);
    return billers.map(toBillerResponseDto);
  }

  @Get(':id/fields')
  async getRequiredFields(
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<readonly BillerServiceResponseDto[]> {
    try {
      const services = await this.catalogService.getRequiredFields(id);
      return services.map(toBillerServiceResponseDto);
    } catch (error: unknown) {
      throw mapCatalogError(error);
    }
  }

  @Post()
  @Roles('admin')
  @HttpCode(HttpStatus.CREATED)
  async createBiller(
    @Body() dto: CreateBillerDto,
  ): Promise<BillerResponseDto> {
    try {
      const created = await this.catalogService.createBiller(dto);
      return toBillerResponseDto(created);
    } catch (error: unknown) {
      throw mapCatalogError(error);
    }
  }

  @Patch(':id')
  @Roles('admin')
  async updateBiller(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateBillerDto,
  ): Promise<BillerResponseDto> {
    try {
      const updated = await this.catalogService.updateBiller(id, dto);
      return toBillerResponseDto(updated);
    } catch (error: unknown) {
      throw mapCatalogError(error);
    }
  }

  @Patch(':id/disable')
  @Roles('admin')
  async disableBiller(
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<BillerResponseDto> {
    try {
      const disabled = await this.catalogService.disableBiller(id);
      return toBillerResponseDto(disabled);
    } catch (error: unknown) {
      throw mapCatalogError(error);
    }
  }
}

function mapCatalogError(error: unknown): Error {
  if (error instanceof BillerNotFoundError) {
    return new NotFoundException(error.message);
  }
  if (error instanceof BillerDisabledError) {
    return new BadRequestException({
      code: error.code,
      message: error.message,
    });
  }
  if (error instanceof DuplicateBillerCodeError) {
    return new ConflictException(error.message);
  }
  if (
    error instanceof InvalidFieldDefinitionError ||
    error instanceof InvalidServiceAmountRangeError
  ) {
    return new UnprocessableEntityException(error.message);
  }
  if (error instanceof Error) {
    return error;
  }
  return new Error(String(error));
}
