import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User, Role } from '../../users/entities/user.entity';
import * as bcrypt from 'bcrypt';

@Injectable()
export class SeedService implements OnModuleInit {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
  ) {}

  async onModuleInit() {
    await this.seedAdminUser();
  }

  private async seedAdminUser() {
    // 检查是否已存在管理员账号
    const existingAdmin = await this.userRepository.findOneBy({ role: Role.ADMIN });
    if (existingAdmin) {
      console.log('管理员账号已存在，跳过初始化');
      return;
    }

    // 创建默认管理员账号
    const adminUser = this.userRepository.create({
      username: 'admin',
      password: await bcrypt.hash('admin123', 10),
      email: 'admin@example.com',
      phone: '13800138000',
      department: '管理部',
      role: Role.ADMIN,
    });

    await this.userRepository.save(adminUser);
    console.log('默认管理员账号创建成功');
  }
}
