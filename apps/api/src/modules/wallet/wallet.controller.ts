import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { WalletService } from './wallet.service';

@ApiTags('wallet')
@ApiBearerAuth()
@Controller('wallet')
export class WalletController {
  constructor(private readonly wallet: WalletService) {}

  @Get()
  myWallet(@CurrentUser('id') userId: string) {
    return this.wallet.getWallet(userId);
  }

  @Get('transactions')
  transactions(@CurrentUser('id') userId: string) {
    return this.wallet.listTransactions(userId);
  }
}
