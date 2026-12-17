import {Injectable} from '@nestjs/common';
import type {OnModuleDestroy} from '@nestjs/common';

/** Broadcasts graceful NestJS shutdown across all feature modules. */
@Injectable()
export class ShutdownService implements OnModuleDestroy {
  private readonly controller = new AbortController();

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  onModuleDestroy(): void {
    this.controller.abort();
  }
}
