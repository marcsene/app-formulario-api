/**
 * Sistema de cola para solicitudes a Gemini 2.5 Pro
 * Rate limit: 2 requests per minute (120 segundos)
 * Para ser conservadores, procesamos 1 cada 35 segundos
 */

class GeminiQueue {
  constructor() {
    this.queue = [];
    this.processing = false;
    this.lastRequestTime = 0;
    this.MIN_INTERVAL_MS = 35000; // 35 segundos entre solicitudes
    this.stats = {
      processed: 0,
      failed: 0,
      queued: 0,
    };
  }

  /**
   * Agregar una solicitud a la cola
   * @param {Function} apiCall - Función async que ejecuta la llamada a Gemini
   * @param {Object} metadata - Metadatos para logging (courseId, materialIndex, type)
   * @returns {Promise} - Resuelve cuando la solicitud se completa
   */
  enqueue(apiCall, metadata = {}) {
    return new Promise((resolve, reject) => {
      const queueItem = {
        apiCall,
        metadata,
        resolve,
        reject,
        enqueuedAt: Date.now(),
        retries: 0,
      };

      this.queue.push(queueItem);
      this.stats.queued = this.queue.length;

      console.log(
        `[GeminiQueue] Enqueued ${metadata.type || "request"} for course ${
          metadata.courseId || "?"
        }, material ${metadata.materialIndex || "?"}. Queue size: ${
          this.queue.length
        }`
      );

      // Iniciar procesamiento si no está activo
      if (!this.processing) {
        this.processQueue();
      }
    });
  }

  async processQueue() {
    if (this.processing) return;
    this.processing = true;

    while (this.queue.length > 0) {
      const item = this.queue[0];
      const now = Date.now();
      const timeSinceLastRequest = now - this.lastRequestTime;

      // Si no ha pasado suficiente tiempo, esperar
      if (
        this.lastRequestTime > 0 &&
        timeSinceLastRequest < this.MIN_INTERVAL_MS
      ) {
        const waitTime = this.MIN_INTERVAL_MS - timeSinceLastRequest;
        console.log(
          `[GeminiQueue] Waiting ${Math.ceil(
            waitTime / 1000
          )}s before next request (rate limiting)`
        );
        await this.sleep(waitTime);
      }

      // Remover de la cola y procesar
      this.queue.shift();
      this.stats.queued = this.queue.length;

      const waitedMs = Date.now() - item.enqueuedAt;
      console.log(
        `[GeminiQueue] Processing ${
          item.metadata.type || "request"
        } (waited ${Math.ceil(waitedMs / 1000)}s in queue). Remaining: ${
          this.queue.length
        }`
      );

      try {
        this.lastRequestTime = Date.now();
        const result = await this.executeWithRetry(item);
        this.stats.processed++;
        item.resolve(result);
      } catch (error) {
        this.stats.failed++;
        console.error(
          `[GeminiQueue] Failed ${item.metadata.type || "request"}:`,
          error.message
        );
        item.reject(error);
      }
    }

    this.processing = false;
    console.log(
      `[GeminiQueue] Queue empty. Stats: ${this.stats.processed} processed, ${this.stats.failed} failed`
    );
  }

  async executeWithRetry(item, maxRetries = 2) {
    const { apiCall, metadata } = item;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        if (attempt > 0) {
          const backoffMs = Math.min(1000 * Math.pow(2, attempt), 10000);
          console.log(
            `[GeminiQueue] Retry ${attempt}/${maxRetries} after ${backoffMs}ms for ${
              metadata.type || "request"
            }`
          );
          await this.sleep(backoffMs);
        }

        const result = await apiCall();
        if (attempt > 0) {
          console.log(
            `[GeminiQueue] Success on retry ${attempt} for ${
              metadata.type || "request"
            }`
          );
        }
        return result;
      } catch (error) {
        // Si es un error 429 (rate limit) o 503/505 (service unavailable), reintentar
        const isRetryable =
          error.message?.includes("429") ||
          error.message?.includes("503") ||
          error.message?.includes("505") ||
          error.message?.includes("rate limit") ||
          error.message?.includes("overloaded");

        if (attempt < maxRetries && isRetryable) {
          console.warn(
            `[GeminiQueue] Retryable error on attempt ${attempt + 1}: ${
              error.message
            }`
          );
          continue;
        }

        // Si no es reintentar o ya agotamos intentos, lanzar el error
        throw error;
      }
    }

    throw new Error(
      `Failed after ${maxRetries} retries for ${metadata.type || "request"}`
    );
  }

  sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Obtener estadísticas de la cola
   */
  getStats() {
    return {
      ...this.stats,
      queued: this.queue.length,
      processing: this.processing,
      queuedItems: this.queue.map((item) => ({
        type: item.metadata.type,
        courseId: item.metadata.courseId,
        materialIndex: item.metadata.materialIndex,
        enqueuedAt: item.enqueuedAt,
        waitingSeconds: Math.ceil((Date.now() - item.enqueuedAt) / 1000),
      })),
    };
  }

  /**
   * Limpiar cola (solo para emergencias o testing)
   */
  clear() {
    const cleared = this.queue.length;
    this.queue.forEach((item) =>
      item.reject(new Error("Queue cleared by admin"))
    );
    this.queue = [];
    this.stats.queued = 0;
    console.log(`[GeminiQueue] Cleared ${cleared} pending requests`);
    return cleared;
  }
}

// Instancia singleton
const geminiQueue = new GeminiQueue();

module.exports = geminiQueue;
