import { Module } from '@nestjs/common';
import { SearchAI } from './search-ai.service';
import { SearchProfiles } from './profiles.service';
import { ProductSearch } from './search.service';

@Module({ providers: [ProductSearch, SearchAI, SearchProfiles], exports: [ProductSearch, SearchAI, SearchProfiles] })
export class ProductSearchModule {}
