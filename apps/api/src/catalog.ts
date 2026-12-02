import { Controller, Get } from '@nestjs/common';
import { Db } from './db';

@Controller('catalog')
export class CatalogController {
  constructor(private db: Db) {}

  @Get()
  async list() {
    const services = await this.db.serviceCategory.findMany({ orderBy: { name: 'asc' } });
    return services.map((service) => ({
      id: service.id,
      code: service.code,
      name: service.name,
      description: service.description,
      ownerTeam: service.ownerTeam,
      slaHours: service.slaHours,
      keywords: service.keywords.split(',').filter(Boolean),
    }));
  }
}
