import { APICallError, NoObjectGeneratedError, RetryError } from "ai";

export function gatewayFailure(error: unknown): { category: string; message: string; status: number; upstreamStatus?: number } {
  if (RetryError.isInstance(error)) return gatewayFailure(error.lastError);
  if (NoObjectGeneratedError.isInstance(error)) {
    return { category: "invalid-output", message: "The model did not return a valid CV. Try again, or choose a model that supports structured output.", status: 502 };
  }
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return { category: "timeout", message: "The request timed out. Please try again.", status: 504 };
  }
  const upstreamStatus = APICallError.isInstance(error) ? error.statusCode :
    error instanceof Error && "statusCode" in error && typeof error.statusCode === "number" ? error.statusCode : undefined;
  if (upstreamStatus === 403 && error instanceof Error && /credit card/i.test(error.message) && /free.*credit/i.test(error.message)) {
    return {
      category: "free-credit-eligibility",
      message: "Vercel AI Gateway is blocking free-credit access with a credit-card restriction (HTTP 403). Check billing and free-credit eligibility for the Vercel team that owns this key, or purchase Gateway credits. Your API key is being loaded; changing the environment variable will not resolve this restriction.",
      status: 502,
      upstreamStatus,
    };
  }
  if (upstreamStatus !== undefined) {
    const messages: Record<number, [string, string]> = {
      400: ["invalid-request", "AI Gateway rejected the request. Check that AI_GATEWAY_MODEL supports structured output."],
      401: ["authentication", "AI Gateway rejected the API key. Use a Vercel AI Gateway key in AI_GATEWAY_API_KEY, then restart the server."],
      402: ["credits", "AI Gateway has insufficient credits. Check billing and the key's spending limit in Vercel."],
      403: ["access-denied", "AI Gateway denied access. Check this key's model permissions and your Gateway access policies."],
      404: ["model-not-found", "AI Gateway could not find the model. Check AI_GATEWAY_MODEL uses an available provider/model ID."],
      429: ["rate-limit", "AI Gateway is rate limited. Wait a little and try again, or check your usage limits."],
    };
    const [category, message] = messages[upstreamStatus] ?? ["upstream", "AI Gateway or the model provider is unavailable. Please try again shortly."];
    return { category, message, status: 502, upstreamStatus };
  }
  if (error instanceof Error && error.cause) return gatewayFailure(error.cause);
  return { category: "generation-or-validation", message: "Could not generate your CV. Please try again and check the server's diagnostic category.", status: 502 };
}
