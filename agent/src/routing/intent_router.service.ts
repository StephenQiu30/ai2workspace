import {Injectable} from '@nestjs/common';
import {routeIntent} from './intent_router.js';
import type {
  RouteDecision,
  RouteInput,
  SemanticClassifier,
} from './intent_router.js';

@Injectable()
export class IntentRouterService {
  route(
    input: RouteInput,
    options: {classifier?: SemanticClassifier; signal?: AbortSignal} = {},
  ): Promise<RouteDecision> {
    return routeIntent(input, options);
  }
}
