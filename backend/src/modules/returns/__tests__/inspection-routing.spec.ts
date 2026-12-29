import { Test } from '@nestjs/testing';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { Type } from '@nestjs/common';
import request from 'supertest';
import { JwtAuthGuard } from '@core/guards/jwt-auth.guard';
import { PermissionGuard } from '@core/guards/permission.guard';
import { LocationScopeGuard } from '@core/guards/location-scope.guard';
import { ReturnsModule } from '../returns.module';
import { RmaQueueService } from '../application/services/rma-queue.service';
import { ReturnInspectionService } from '../application/services/return-inspection.service';
import { AdminRmaQueueController } from '../presentation/controllers/admin-rma-queue.controller';
import { AdminReturnController } from '../presentation/controllers/admin-return.controller';

it('routes inspection queue and individual inspection separately in module order', async () => {
  const controllers: Type[] = Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, ReturnsModule);
  const queue = jest.fn().mockReturnValue({ queueName: 'INSPECTION' });
  const detail = jest.fn().mockReturnValue({ inspectionCode: 'TEST' });
  const builder = Test.createTestingModule({
    controllers: controllers.filter(c => c === AdminRmaQueueController || c === AdminReturnController),
    providers: [
      { provide: RmaQueueService, useValue: { getInspectionQueue: queue } },
      { provide: ReturnInspectionService, useValue: { getInspectionByReturnOrderId: detail } },
    ],
  }).useMocker(() => ({}));
  for (const guard of [JwtAuthGuard, PermissionGuard, LocationScopeGuard])
    builder.overrideGuard(guard).useValue({ canActivate: () => true });
  const app = (await builder.compile()).createNestApplication();
  try {
    await app.listen(0, '127.0.0.1');
    const http = request(await app.getUrl());
    await http.get('/admin/returns/queues/inspection').expect(200, { queueName: 'INSPECTION' });
    expect(queue).toHaveBeenCalledTimes(1);
    expect(detail).not.toHaveBeenCalled();
    const id = '58279926-0c2d-45ad-ba97-64a494952396';
    await http.get('/admin/returns/' + id + '/inspection').expect(200, { inspectionCode: 'TEST' });
    expect(detail).toHaveBeenCalledWith(id);
  } finally {
    await app.close();
  }
});
