import { Global, Module } from '@nestjs/common';
import { LocalDiskStorageProvider } from './local-disk-storage.provider';
import { LocalStorageController } from './local-storage.controller';
import { S3StorageProvider } from './s3-storage.provider';
import { STORAGE_PROVIDER, StorageProvider } from './storage.types';

@Global()
@Module({
  controllers: [LocalStorageController],
  providers: [
    LocalDiskStorageProvider,
    S3StorageProvider,
    {
      provide: STORAGE_PROVIDER,
      useFactory: (
        s3Provider: S3StorageProvider,
        localProvider: LocalDiskStorageProvider,
      ): StorageProvider => {
        return process.env.S3_BUCKET ? s3Provider : localProvider;
      },
      inject: [S3StorageProvider, LocalDiskStorageProvider],
    },
  ],
  exports: [STORAGE_PROVIDER, LocalDiskStorageProvider, S3StorageProvider],
})
export class StorageModule {}
