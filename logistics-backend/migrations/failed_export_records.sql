-- 创建导出失败记录表
-- 如果表已存在，可以删除后重新执行

CREATE TABLE IF NOT EXISTS `failed_export_records` (
  `id` int NOT NULL AUTO_INCREMENT,
  `task_id` int NOT NULL,
  `task_name` varchar(100) NOT NULL,
  `order_number` text,
  `customer_name` text,
  `error_reason` text,
  `status` enum('pending', 'exported', 'failed', 'deleted') DEFAULT 'pending',
  `exported_file_name` varchar(255),
  `exported_at` timestamp NULL DEFAULT NULL,
  `exported_by` varchar(50),
  `original_data` json,
  `remark` text,
  `created_at` timestamp DEFAULT CURRENT_TIMESTAMP,
  `updated_at` timestamp DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  INDEX `idx_task_id` (`task_id`),
  INDEX `idx_created_at` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 验证表是否创建成功
DESCRIBE failed_export_records;
