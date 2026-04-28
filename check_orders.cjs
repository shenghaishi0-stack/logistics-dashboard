const mysql = require('mysql2/promise');

async function checkRecentOrders() {
  try {
    const connection = await mysql.createConnection({
      host: 'localhost',
      user: 'root',
      password: '@www123',
      database: 'logistics'
    });

    console.log('=== 检查最近导入的订单 ===');
    
    const [rows] = await connection.execute(
      'SELECT id, order_number, customer_name, carrier, created_at FROM orders ORDER BY created_at DESC LIMIT 10'
    );
    
    console.log(`找到 ${rows.length} 条订单记录:`);
    console.table(rows);
    
    await connection.end();
  } catch (error) {
    console.error('数据库查询错误:', error.message);
  }
}

checkRecentOrders();