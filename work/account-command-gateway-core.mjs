import { createRateLimitGuard, isRequestRateLimitedError } from "./rate-limit-guard.mjs";
import {
  TRANSPORT_MARKS_REQUEST_START,
  TRANSPORT_REQUEST_STATE,
} from "./account-command-gateway-protocol.mjs";
import {
  emitFlowerOrderTrace,
  flowerOrderTraceChanged,
  summarizeFlowerOrderTrace,
} from "./account-command-gateway-protocol.mjs";

const ACCOUNT_COMMAND_GATEWAY = Symbol("xjskp.account-command-gateway");

function assertTransport(transport) {
  if (!transport || typeof transport.request !== "function") {
    throw new TypeError("AccountCommandGateway requires a request-capable transport");
  }
}

function assertFactory(factory, name) {
  if (typeof factory !== "function") {
    throw new TypeError(`AccountCommandGateway requires ${name}`);
  }
}

export function isAccountCommandGateway(value) {
  return value?.[ACCOUNT_COMMAND_GATEWAY] === true;
}

export function createAccountCommandGateway({
  transport: initialTransport,
  token: initialToken = null,
  syncRef = { current: null },
  contextRef = {},
  createExperienceClient,
  runAtRequestBoundary,
  rateLimitGuard: outerRateLimitGuard = null,
  rateLimitWindowMs,
  rateLimitMaxRequestsPerWindow,
  rateLimitMinBackoffMs,
  rateLimitMaxBackoffMs,
  onRateLimited,
  onFlowerOrderSyncTrace,
  requestGate = null,
} = {}) {
  assertTransport(initialTransport);
  assertFactory(createExperienceClient, "createExperienceClient");
  assertFactory(runAtRequestBoundary, "runAtRequestBoundary");
  if (!syncRef || typeof syncRef !== "object" || !("current" in syncRef)) {
    throw new TypeError("AccountCommandGateway requires a mutable syncRef");
  }
  if (!contextRef || typeof contextRef !== "object") {
    throw new TypeError("AccountCommandGateway requires a mutable contextRef");
  }

  let transport = initialTransport;
  let token = initialToken;
  let requestQueue = Promise.resolve();
  let sessionGeneration = 1;

  const rateLimitGuard = outerRateLimitGuard
    || createRateLimitGuard({
      windowMs: rateLimitWindowMs,
      maxRequestsPerWindow: rateLimitMaxRequestsPerWindow,
      minBackoffMs: rateLimitMinBackoffMs,
      maxBackoffMs: rateLimitMaxBackoffMs,
    });
  const notifyRateLimited = typeof onRateLimited === "function"
    ? onRateLimited
    : null;
  // 可选发送闸门：只由调用方注入；未注入时本文件的行为逐字保持原样。
  const sendGate = requestGate && typeof requestGate.assertCanSend === "function"
    ? requestGate
    : null;
  const emitFlowerOrderSyncTrace = typeof onFlowerOrderSyncTrace === "function"
    ? onFlowerOrderSyncTrace
    : null;
  const getFlowerOrderSyncTraceSink = () => (
    emitFlowerOrderSyncTrace
    || (typeof contextRef.onFlowerOrderSyncTrace === "function"
      ? contextRef.onFlowerOrderSyncTrace
      : null)
  );

  const privateTransport = Object.freeze({
    async request(iface, args, requestToken = token, requestContext = {}) {
      // 普通 transport 仍按旧行为保守置 started=true；带停止守卫等自行在“真正调用底层发送前”
      // 置位的 transport（TRANSPORT_MARKS_REQUEST_START）则由它负责，避免把发前停止误判成未知。
      const transportRequestState = requestContext?.[TRANSPORT_REQUEST_STATE];
      if (transportRequestState && transport?.[TRANSPORT_MARKS_REQUEST_START] !== true) {
        transportRequestState.started = true;
      }
      return transport.request(iface, args, requestToken, requestContext);
    },
    close() {
      return transport.close?.();
    },
  });
  const experienceClient = createExperienceClient(
    privateTransport,
    initialToken,
    syncRef,
    contextRef,
    {
      rateLimitGuard,
      onRateLimited,
      rateLimitWindowMs,
      rateLimitMaxRequestsPerWindow,
      rateLimitMinBackoffMs,
      rateLimitMaxBackoffMs,
    },
  );
  if (!experienceClient || typeof experienceClient.request !== "function") {
    throw new TypeError("createExperienceClient must return a request-capable client");
  }

  const enqueue = (operation) => {
    const run = requestQueue.then(operation, operation);
    requestQueue = run.catch(() => {});
    return run;
  };

  const gateway = {
    [ACCOUNT_COMMAND_GATEWAY]: true,

    request(iface, args = {}, requestToken = token, requestContext = {}) {
      const queuedGeneration = sessionGeneration;
      return enqueue(async () => {
        if (queuedGeneration !== sessionGeneration) {
          const error = new Error("Account command belongs to a stale transport generation");
          error.code = "STALE_ACCOUNT_COMMAND_GENERATION";
          error.iface = iface;
          throw error;
        }
        // 在队列内、真正拿限流预算/进请求边界之前判定。已入队的下一请求也会在此被截停，
        // 已在途的当前 Promise 不受影响；闸门不得发请求。
        if (sendGate) sendGate.assertCanSend(iface);
        const boundaryContext = {
          ...contextRef,
          ...requestContext,
          iface,
          sessionGeneration,
        };
        await rateLimitGuard.acquire(iface);
        const transportRequestState = { started: false };
        const gatewayRequestContext = {
          ...requestContext,
          [TRANSPORT_REQUEST_STATE]: transportRequestState,
        };
        try {
          return await runAtRequestBoundary(
            boundaryContext,
            async () => {
              try {
                const result = await experienceClient.request(
                  iface,
                  args,
                  requestToken ?? token,
                  gatewayRequestContext,
                );
                rateLimitGuard.observeSuccess(iface);
                return result;
              } catch (requestError) {
                if (isRequestRateLimitedError(requestError)) {
                  const backoffMs = rateLimitGuard.recordRateLimited(iface);
                  notifyRateLimited?.({
                    iface,
                    backoffMs,
                    message: requestError?.message || String(requestError),
                    error: requestError,
                  });
                }
                throw requestError;
              }
            },
            () => transport.close?.(),
          );
        } catch (requestError) {
          if (requestError && typeof requestError === "object") {
            requestError.transportRequestStarted = transportRequestState.started === true;
          }
          throw requestError;
        }
      });
    },

    observeSync(syncValue, context = {}) {
      const before = summarizeFlowerOrderTrace(syncRef.current);
      const persistentExperienceGuardState = syncRef.current?.$experienceGuardState;
      syncRef.current = persistentExperienceGuardState
        ? { ...syncValue, $experienceGuardState: persistentExperienceGuardState }
        : syncValue;
      Object.assign(contextRef, context);
      const after = summarizeFlowerOrderTrace(syncRef.current);
      if (flowerOrderTraceChanged(before, after)) {
        emitFlowerOrderTrace(getFlowerOrderSyncTraceSink(), {
          step: "flowerOrderObserveSyncTrace",
          context: {
            cycle: context?.cycle ?? null,
            source: context?.source ?? null,
            step: context?.step ?? null,
          },
          before,
          after,
        });
      }
      return syncRef.current;
    },

    updateContext(context = {}) {
      Object.assign(contextRef, context);
    },

    getSyncValue() {
      return syncRef.current;
    },

    getRateLimitState() {
      return rateLimitGuard.snapshot();
    },

    getSessionGeneration() {
      return sessionGeneration;
    },

    async flush() {
      await requestQueue;
    },

    async replaceTransport(nextTransport, options = {}) {
      assertTransport(nextTransport);
      await requestQueue;
      transport = nextTransport;
      if (Object.hasOwn(options, "token")) token = options.token;
      if (Object.hasOwn(options, "syncValue")) {
        syncRef.current = options.syncValue;
        experienceClient.observeAuthoritativeSync?.(
          options.syncValue,
          options.context?.source || "gateway-reconnect",
          options.context || {},
        );
      }
      if (options.context && typeof options.context === "object") {
        Object.assign(contextRef, options.context);
      }
      sessionGeneration += 1;
      return sessionGeneration;
    },

    close() {
      return transport.close?.();
    },
  };

  return Object.freeze(gateway);
}
