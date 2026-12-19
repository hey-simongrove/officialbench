export async function register() {
  if (
    process.env.NEXT_RUNTIME === "nodejs" &&
    process.env.NODE_ENV === "development" &&
    process.env.DATABASE_URL
  ) {
    // 在首页编译期间完成远程 MySQL 握手，首次请求仍实时查询。
    const { getPool } = await import("@ob/core/db");
    void getPool()
      .getConnection()
      .then((connection) => connection.release())
      .catch(() => console.warn("MySQL 预连接失败，首次请求时将重新连接"));
  }
}
