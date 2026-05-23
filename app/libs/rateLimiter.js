const { RateLimiterRedis } = require('rate-limiter-flexible');

/**
 * Rate limiter configurations for different endpoint types
 */
const rateLimiterConfigs = {
  // Global API rate limiting (applies to all endpoints)
  global: {
    storeClient: null, // Will be set during initialization
    keyPrefix: 'rate-limit:global',
    points: 100, // 100 requests
    duration: 60, // per minute
  },
  
  // Authentication endpoints (login, refresh)
  auth: {
    storeClient: null,
    keyPrefix: 'rate-limit:auth',
    points: 10, // 10 attempts
    duration: 300, // per 5 minutes
  },
  
  // User-specific endpoints (diaries, categories)
  user: {
    storeClient: null,
    keyPrefix: 'rate-limit:user',
    points: 50, // 50 requests
    duration: 60, // per minute
  },
  
  // Admin endpoints (if any)
  admin: {
    storeClient: null,
    keyPrefix: 'rate-limit:admin',
    points: 30, // 30 requests
    duration: 60, // per minute
  },
  
  // Burst protection for DDoS mitigation
  burst: {
    storeClient: null,
    keyPrefix: 'rate-limit:burst',
    points: 20, // 20 requests
    duration: 10, // per 10 seconds
  }
};

/**
 * Create rate limiter instances for different strategies
 * @param {Object} redisClient - Redis client instance
 * @returns {Object} - Object containing rate limiter instances
 */
function createRateLimiters(redisClient) {
  const limiters = {};
  
  for (const [key, config] of Object.entries(rateLimiterConfigs)) {
    limiters[key] = new RateLimiterRedis({
      storeClient: redisClient,
      ...config
    });
  }
  
  return limiters;
}

/**
 * DDoS protection middleware
 * Detects and mitigates basic DDoS attacks
 * @param {Object} limiters - Rate limiter instances
 * @returns {Function} - Fastify middleware function
 */
function ddosProtectionMiddleware(limiters) {
  return async (request, reply, done) => {
    try {
      const ip = request.userIP || request.ip || request.connection.remoteAddress;
      
      // Check burst limit first (DDoS protection)
      await limiters.burst.consume(ip);
      
      // Add DDoS detection headers
      reply.header('X-DDOS-Protection', 'enabled');
      reply.header('X-RateLimit-Burst-Remaining', 
        (await limiters.burst.get(ip))?.remainingPoints || 0);
      
      done();
    } catch (err) {
      // DDoS attack detected
      const msBeforeNext = err.msBeforeNext || 5000; // 5 seconds default
      reply.header('Retry-After', Math.round(msBeforeNext / 1000));
      reply.header('X-DDOS-Protection', 'triggered');
      reply.header('X-RateLimit-Burst-Remaining', 0);
      
      // Log potential DDoS attack
      const debug = require('debug')('money-diary-server:->middleware->rateLimiter');
      debug(`Potential DDoS attack detected from IP: ${ip}`);
      
      reply.code(429).send({
        error: 'Too Many Requests',
        message: 'Rate limit exceeded - possible DDoS protection triggered'
      });
    }
  };
}

/**
 * Global rate limiting middleware
 * @param {Object} limiters - Rate limiter instances
 * @returns {Function} - Fastify middleware function
 */
function globalRateLimitMiddleware(limiters) {
  return async (request, reply, done) => {
    try {
      const ip = request.userIP || request.ip || request.connection.remoteAddress;
      
      // Apply global rate limit
      await limiters.global.consume(ip);
      
      // Add rate limit headers
      const globalRes = await limiters.global.get(ip);
      reply.header('X-RateLimit-Global-Remaining', 
        globalRes ? globalRes.remainingPoints : 0);
      reply.header('X-RateLimit-Global-Limit', limiters.global.points);
      reply.header('X-RateLimit-Global-Reset', 
        Math.ceil(Date.now() / 1000) + limiters.global.duration);
      
      done();
    } catch (err) {
      const msBeforeNext = err.msBeforeNext || 1000;
      reply.header('Retry-After', Math.round(msBeforeNext / 1000));
      reply.header('X-RateLimit-Global-Remaining', 0);
      reply.code(429).send({
        error: 'Too Many Requests',
        message: 'Global rate limit exceeded'
      });
    }
  };
}

/**
 * User-based rate limiting middleware
 * Applies stricter limits for authenticated users
 * @param {Object} limiters - Rate limiter instances
 * @returns {Function} - Fastify middleware function
 */
function userRateLimitMiddleware(limiters) {
  return async (request, reply, done) => {
    try {
      // Use user ID if available, otherwise fall back to IP
      const userId = request.user?.id || request.headers['x-user-id'];
      const ip = request.userIP || request.ip || request.connection.remoteAddress;
      const key = userId ? `user:${userId}` : `ip:${ip}`;
      
      // Apply user-based rate limit
      await limiters.user.consume(key);
      
      // Add rate limit headers
      const userRes = await limiters.user.get(key);
      reply.header('X-RateLimit-User-Remaining', 
        userRes ? userRes.remainingPoints : 0);
      reply.header('X-RateLimit-User-Limit', limiters.user.points);
      reply.header('X-RateLimit-User-Reset', 
        Math.ceil(Date.now() / 1000) + limiters.user.duration);
      
      done();
    } catch (err) {
      const msBeforeNext = err.msBeforeNext || 1000;
      reply.header('Retry-After', Math.round(msBeforeNext / 1000));
      reply.header('X-RateLimit-User-Remaining', 0);
      reply.code(429).send({
        error: 'Too Many Requests',
        message: 'User rate limit exceeded'
      });
    }
  };
}

/**
 * Authentication-specific rate limiting middleware
 * Strict limits for login and auth endpoints
 * @param {Object} limiters - Rate limiter instances
 * @returns {Function} - Fastify middleware function
 */
function authRateLimitMiddleware(limiters) {
  return async (request, reply, done) => {
    try {
      const ip = request.userIP || request.ip || request.connection.remoteAddress;
      
      // Apply auth rate limit
      await limiters.auth.consume(ip);
      
      // Add rate limit headers
      const authRes = await limiters.auth.get(ip);
      reply.header('X-RateLimit-Auth-Remaining', 
        authRes ? authRes.remainingPoints : 0);
      reply.header('X-RateLimit-Auth-Limit', limiters.auth.points);
      reply.header('X-RateLimit-Auth-Reset', 
        Math.ceil(Date.now() / 1000) + limiters.auth.duration);
      
      done();
    } catch (err) {
      const msBeforeNext = err.msBeforeNext || 1000;
      reply.header('Retry-After', Math.round(msBeforeNext / 1000));
      reply.header('X-RateLimit-Auth-Remaining', 0);
      reply.code(429).send({
        error: 'Too Many Requests',
        message: 'Authentication rate limit exceeded'
      });
    }
  };
}

module.exports = {
  createRateLimiters,
  ddosProtectionMiddleware,
  globalRateLimitMiddleware,
  userRateLimitMiddleware,
  authRateLimitMiddleware
};