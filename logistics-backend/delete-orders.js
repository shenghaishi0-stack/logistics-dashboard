const mysql = require('mysql2/promise');

async function deleteAllOrders() {
  const connection = await mysql.createConnection({
    host: 'localhost',
    port: 3306,
    user: 'root',
    password: '@www123',
    database: 'logistics'
  });

  try {
    const [result] = await connection.execute('DELETE FROM orders');
    console.log(`已删除 ${result.affectedRows} 条订单记录`);
  } finally {
    await connection.end();
  }
}

deleteAllOrders().catch(console.error);
