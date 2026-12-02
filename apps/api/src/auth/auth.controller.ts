import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { AuthenticatedUser } from '@flowpilot/contracts';
import { z } from 'zod';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { CurrentUser } from './current-user.decorator';

const DevLoginSchema = z.object({
  email: z.string().email(),
});
type DevLoginInput = z.infer<typeof DevLoginSchema>;

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    @Inject(AuthService)
    private readonly authService: AuthService,
  ) {}

  @Get('me')
  @UseGuards(AuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get the currently authenticated user profile' })
  @ApiResponse({ status: 200, description: 'Authenticated user profile' })
  @ApiResponse({ status: 401, description: 'Missing or invalid authentication token' })
  public getMe(@CurrentUser() user: AuthenticatedUser): AuthenticatedUser {
    return user;
  }

  @Post('dev-login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Sign in as a synthetic seeded user (development/test environments only)',
  })
  @ApiResponse({ status: 200, description: 'Issued local development bearer token' })
  @ApiResponse({ status: 403, description: 'Disabled in production' })
  public async devLogin(
    @Body(new ZodValidationPipe(DevLoginSchema)) body: DevLoginInput,
  ): Promise<{ accessToken: string; user: AuthenticatedUser }> {
    return this.authService.devLogin(body.email);
  }
}
