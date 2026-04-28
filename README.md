# 智能物流看板

## 项目介绍
智能物流看板是一个基于前后端分离架构的企业级物流管理系统，提供订单管理、部门管理、物流信息查询、预警监控等功能，帮助企业实现物流信息的集中管理和实时监控。

### 核心特性
- **实时物流追踪**：集成第三方物流API，实时获取物流信息
- **智能状态识别**：自动识别物流状态，包括异常件状态
- **预警系统**：延迟发货预警、运输异常预警
- **批量操作**：支持批量导入、导出、刷新物流信息
- **多维度统计**：按部门、客户、时间等多维度统计分析
- **权限管理**：基于JWT的用户认证和权限控制
- **操作审计**：完整的操作日志记录，支持历史数据滚动查看
- **定时任务**：自动定时刷新物流信息（早上6:00和中午12:30）

## 技术栈

### 前端
- **React 19.2.3**：UI 框架
- **TypeScript 5.8.2**：类型安全
- **Vite 6.2.0**：构建工具
- **Zustand 5.0.9**：状态管理
- **Axios 1.13.2**：HTTP 客户端
- **Recharts 3.6.0**：数据可视化
- **Lucide React 0.562.0**：图标库

### 后端
- **NestJS 11.0.1**：Node.js 框架
- **TypeScript 5.7.3**：类型安全
- **TypeORM 0.3.28**：ORM 工具
- **MySQL 8.0**：数据库
- **Redis 5.10.0**：缓存和分布式锁
- **JWT**：认证机制
- **BullMQ 5.66.5**：消息队列
- **@nestjs/schedule 6.1.1**：定时任务调度

## 功能特性

### 订单管理
- 订单列表展示，支持筛选和搜索
- 订单详情查看和物流轨迹展示
- 订单状态管理（待发货、运输中、已签收、已退回、运输异常）
- 订单数据导出（Excel格式）
- 批量导入订单（支持Excel/CSV格式）
- 手动/批量刷新物流信息
- 订单删除/恢复（软删除）
- 批量删除订单

### 部门管理
- 部门列表展示
- 部门信息查看
- 按部门统计订单数据

### 物流代理
- 物流信息查询与同步
- 物流状态自动识别（7种标准状态）
- 物流公司代码映射（支持100+家快递公司）
- 异常件状态智能识别
- 物流信息批量查询
- 自动重试机制

### 用户管理
- 用户注册和登录
- 用户信息管理
- 权限管理（管理员/普通用户）
- 密码加密存储

### 操作日志
- 完整的操作记录
- 历史数据滚动查看
- 支持按条件筛选
- 操作类型分类（导入、导出、删除、更新等）
- 目标类型分类（订单、用户、部门、系统）

### 任务调度
- 定时任务调度（每天早上6:00和中午12:30）
- 物流信息自动刷新
- 分布式锁防止并发执行
- 任务执行日志记录

## 安装步骤

### 前置条件
- Node.js 18.x 或更高版本
- npm 或 yarn 包管理器
- MySQL 8.0 数据库
- Redis 5.0 或更高版本（用于缓存和分布式锁）

### Redis安装和启动

#### Windows系统
1. 下载Redis for Windows
2. 解压到指定目录
3. 启动Redis服务：
```bash
cd C:\redis
redis-server.exe redis.windows.conf
```

#### Linux/Mac系统
```bash
# Ubuntu/Debian
sudo apt-get install redis-server
sudo systemctl start redis

# macOS
brew install redis
brew services start redis
```

#### Docker方式（推荐）
```bash
# 拉取Redis镜像
docker pull redis:7.0

# 启动Redis容器
docker run -d -p 6379:6379 --name logistics-redis redis:7.0

# 测试连接
docker exec -it logistics-redis redis-cli ping
# 应该返回：PONG
```

### 前端安装
1. 进入项目根目录
```bash
cd c:\Users\weird\Desktop\gitee\logistics-panel-master
```

2. 安装依赖
```bash
npm install
```

### 后端安装
1. 进入后端目录
```bash
cd c:\Users\weird\Desktop\gitee\logistics-panel-master\logistics-backend
```

2. 安装依赖
```bash
npm install
```

## 运行方法

### 1. 启动数据库
- 使用本地 MySQL 或 Docker 运行 MySQL
- 创建数据库：`logistics`
- 配置数据库用户和密码

### 2. 启动Redis
```bash
# Windows
redis-server.exe

# Linux/Mac
redis-server

# Docker
docker start logistics-redis
```

### 3. 配置环境变量

#### 后端环境变量
编辑 `logistics-backend/.env` 文件：
```env
# Database Configuration
DB_HOST=localhost
DB_PORT=3306
DB_USERNAME=root
DB_PASSWORD=password
DB_NAME=logistics

# Redis Configuration
REDIS_HOST=localhost
REDIS_PORT=6379

# JWT Configuration
JWT_SECRET=your_jwt_secret_key_here
JWT_EXPIRATION_TIME=3600s

# Server Configuration
PORT=3001
```

### 4. 启动后端服务

```bash
# 开发模式
cd c:\Users\weird\Desktop\gitee\logistics-panel-master\logistics-backend
npm run start:dev

# 生产模式
npm run build
npm run start:prod
```

后端服务默认运行在 `http://localhost:3001`

### 5. 启动前端服务

```bash
# 开发模式
cd c:\Users\weird\Desktop\gitee\logistics-panel-master
npm run dev

# 生产模式
npm run build
npm run preview
```

前端服务默认运行在 `http://localhost:3000`

## 项目结构

### 前端结构
```
logistics-panel-master/
├── components/         # 通用组件
│   ├── Layout.tsx     # 布局组件
│   └── StatCard.tsx   # 统计卡片组件
├── pages/            # 页面组件
│   ├── Admin.tsx      # 管理后台
│   ├── Dashboard.tsx   # 总控看板
│   ├── DepartmentList.tsx # 部门列表
│   ├── Login.tsx      # 登录页面
│   ├── OrderDetail.tsx # 订单详情
│   ├── Register.tsx   # 注册页面
│   └── UserProfile.tsx # 用户资料
├── services/         # 服务层
│   ├── api.ts        # API服务
│   └── store.ts     # 状态管理
├── utils/           # 工具函数
│   ├── export.ts     # 导出工具
│   └── fileParser.ts # 文件解析工具
├── styles/          # 样式文件
├── types.ts         # 类型定义
├── App.tsx          # 应用入口
├── index.tsx        # 项目入口
├── package.json     # 项目配置
├── vite.config.ts   # Vite配置
└── tsconfig.json    # TypeScript配置
```

### 后端结构
```
logistics-backend/
├── src/
│   ├── auth/              # 认证模块
│   ├── departments/       # 部门模块
│   ├── logistics-proxy/   # 物流代理模块
│   ├── orders/           # 订单模块
│   ├── users/            # 用户模块
│   ├── operation-logs/   # 操作日志模块
│   ├── tasks/            # 任务调度模块
│   ├── common/           # 公共模块
│   ├── app.module.ts     # 应用主模块
│   └── main.ts          # 应用入口
├── .env                 # 环境变量配置
├── .env.example         # 环境变量模板
├── package.json         # 项目配置
└── tsconfig.json        # TypeScript配置
```

## API 接口

### 认证接口
- `POST /api/auth/login` - 用户登录
- `POST /api/auth/register` - 用户注册
- `GET /api/auth/csrf-token` - 获取CSRF令牌

### 订单接口
- `GET /api/orders` - 获取订单列表
- `GET /api/orders/:id` - 获取订单详情
- `POST /api/orders` - 创建订单
- `PUT /api/orders/:id` - 更新订单
- `DELETE /api/orders/:id` - 删除订单
- `POST /api/orders/batch-delete` - 批量删除订单
- `POST /api/orders/import` - 批量导入订单
- `GET /api/orders/export` - 导出订单

### 部门接口
- `GET /api/departments` - 获取部门列表
- `GET /api/departments/:id` - 获取部门详情

### 物流代理接口
- `POST /api/logistics-proxy/create` - 创建物流查询
- `POST /api/logistics-proxy/select` - 选择物流查询
- `POST /api/logistics-proxy/query-and-sync` - 查询并同步物流信息
- `GET /api/logistics-proxy/single` - 单个物流查询

### 操作日志接口
- `GET /api/operation-logs` - 获取操作日志（支持分页）
- `POST /api/operation-logs` - 创建操作日志

### 任务接口
- `POST /api/tasks/refresh` - 手动触发物流刷新

### 用户接口
- `GET /api/users` - 获取用户列表
- `POST /api/users` - 创建用户
- `DELETE /api/users/:id` - 删除用户

## 环境变量说明

### 后端环境变量
- `DB_HOST` - 数据库主机地址
- `DB_PORT` - 数据库端口（默认：3306）
- `DB_USERNAME` - 数据库用户名
- `DB_PASSWORD` - 数据库密码
- `DB_NAME` - 数据库名称
- `REDIS_HOST` - Redis主机地址
- `REDIS_PORT` - Redis端口（默认：6379）
- `JWT_SECRET` - JWT 签名密钥
- `JWT_EXPIRATION_TIME` - JWT 过期时间
- `PORT` - 后端服务端口（默认：3001）

## 定时任务说明

系统配置了两个定时任务，用于自动刷新物流信息：

1. **每日物流刷新**：每天早上6:00执行
   - 任务名称：`logistics-daily-refresh`
   - 功能：刷新所有活跃订单的物流信息
   - 使用分布式锁防止并发执行

2. **中午物流刷新**：每天中午12:30执行
   - 任务名称：`logistics-noon-refresh`
   - 功能：刷新所有活跃订单的物流信息
   - 使用分布式锁防止并发执行

## 系统日志说明

系统日志功能支持历史数据滚动查看：

- **滚动加载**：向下滚动时自动加载更多历史日志
- **实时更新**：每3秒自动刷新最新日志
- **分页查询**：后端支持分页查询，每次加载50条
- **加载状态**：显示加载中的提示信息
- **完成提示**：加载完所有数据后显示"已加载全部日志"

## 开发指南

### 代码规范
- 使用 TypeScript 编写所有代码
- 遵循 ESLint 和 Prettier 代码规范
- 编写清晰的代码注释

### 测试
```bash
# 前端测试
npm run test

# 后端测试
cd logistics-backend
npm run test
```

### 构建
```bash
# 前端构建
npm run build

# 后端构建
cd logistics-backend
npm run build
```

## 注意事项

### 开发环境注意事项
1. 确保数据库服务正常运行
2. 确保Redis服务正常运行
3. 配置正确的环境变量
4. 开发环境下前端会代理 API 请求到后端服务
5. JWT 密钥应使用安全的随机字符串
6. 定期备份数据库数据

### 生产环境注意事项
1. 使用环境变量管理敏感信息
2. 配置HTTPS
3. 配置CORS白名单
4. 启用日志轮转
5. 配置监控和告警
6. 定期备份数据库
7. 配置Redis持久化

## 常见问题

### 1. Redis连接失败
- 检查Redis服务是否启动
- 检查Redis配置是否正确
- 检查防火墙设置

### 2. 物流信息查询失败
- 检查第三方API配置
- 检查快递单号格式
- 检查快递公司代码
- 查看后端日志获取详细错误信息

### 3. 订单状态不更新
- 检查物流信息是否返回
- 检查状态映射逻辑
- 手动刷新物流信息
- 查看数据库中的状态字段

## 许可证

MIT License

## 联系方式

如有问题或建议，请联系项目维护者。
