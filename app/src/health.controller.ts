import {
  Controller,
  Get,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService } from './shared/db';

@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  // Verifies the database is reachable; returns 503 if the query fails.
  @Get()
  async check(): Promise<{ status: string }> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: 'ok' };
    } catch {
      throw new ServiceUnavailableException({ status: 'error' });
    }
  }
}
