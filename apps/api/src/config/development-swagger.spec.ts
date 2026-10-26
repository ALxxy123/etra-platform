import { afterEach, describe, expect, it, vi } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { SwaggerModule } from '@nestjs/swagger';
import { configureDevelopmentSwagger } from './development-swagger';

describe('optional developer documentation', () => {
  afterEach(() => vi.restoreAllMocks());
  const app = {} as INestApplication;
  it('never generates public production documentation', () => {
    const create = vi.spyOn(SwaggerModule, 'createDocument');
    configureDevelopmentSwagger(app, 'production', { warn: vi.fn() });
    expect(create).not.toHaveBeenCalled();
  });
  it('a schema unsupported by JSON Schema does not stop the API', () => {
    vi.spyOn(SwaggerModule, 'createDocument').mockImplementation(() => { throw new Error('Date cannot be represented in JSON Schema'); });
    const setup = vi.spyOn(SwaggerModule, 'setup');
    const warn = vi.fn();
    expect(() => configureDevelopmentSwagger(app, 'development', { warn })).not.toThrow();
    expect(setup).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Date cannot be represented'));
  });
});
