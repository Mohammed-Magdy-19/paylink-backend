import { Body, Controller, Delete, Get, Inject, Put } from '@nestjs/common';
import { BILLER_SWITCHES } from '../tokens';
import { BillerSwitches, SwitchValues } from './biller-switches';
import { UpdateSwitchesDto } from './switches.dto';

// Control endpoints of the failure switches. They are never behind the
// failure-switch middleware, so a DOWN biller can still be switched back.
@Controller('_control/switches')
export class SwitchesController {
  constructor(@Inject(BILLER_SWITCHES) private readonly switches: BillerSwitches) {}

  @Get()
  current(): SwitchValues {
    return this.switches.snapshot();
  }

  @Put()
  update(@Body() dto: UpdateSwitchesDto): SwitchValues {
    return this.switches.update(dto);
  }

  @Delete()
  reset(): SwitchValues {
    return this.switches.reset();
  }
}
