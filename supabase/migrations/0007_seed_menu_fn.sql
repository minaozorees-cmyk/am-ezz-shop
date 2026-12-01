-- =====================================================================
-- المرحلة 1 / ملف 7: المنيو الأولي (بأسعار v8) — دالة seed_menu(org)
-- تُستدعى مرة واحدة من bootstrap.sql. آمنة للتكرار (لا تكرر صنفاً موجوداً).
-- الدالة لا تُمنح لأي دور من التطبيق.
-- ملاحظة: أسعار النوعين مرتبة (بلدي، فينو) أو (صغير، كبير). عدد الأصناف: 56
-- =====================================================================
create function public.seed_menu(p_org uuid) returns int
language plpgsql set search_path = public as $$
declare
  g      jsonb;
  it     jsonb;
  v      jsonb;
  v_cat  uuid;
  v_prod uuid;
  v_gi   int := 0;
  v_pi   int;
  v_n    int := 0;
  v_menu jsonb := $json$[{"cat":"سجق","icon":"🌭","items":[{"n":"سجق","v":[{"n":"بلدي","p":10},{"n":"فينو","p":20}],"art":"sausage"},{"n":"سجق مدخن","v":[{"n":"بلدي","p":10},{"n":"فينو","p":20}],"art":"sausage"},{"n":"سجق بالبسطرمة","v":[{"n":"بلدي","p":10},{"n":"فينو","p":20}],"art":"sausage"},{"n":"سوسيس","v":[{"n":"بلدي","p":15},{"n":"فينو","p":20}],"art":"sausage"}]},{"cat":"كبدة","icon":"🥘","items":[{"n":"كبدة","v":[{"n":"بلدي","p":10},{"n":"فينو","p":20}],"art":"liver"},{"n":"كبد وقوانص فراخ","v":[{"n":"بلدي","p":10},{"n":"فينو","p":20}],"art":"liver"},{"n":"كلاوي وكبدة وليه","v":[{"n":"بلدي","p":15},{"n":"فينو","p":20}],"art":"liver"}]},{"cat":"برجر","icon":"🍔","items":[{"n":"برجر لحمة أو فراخ","v":[{"n":null,"p":30}],"art":"burger"},{"n":"برجر بيض","v":[{"n":null,"p":35}],"art":"burger"},{"n":"برجر بيض + جبنة","v":[{"n":null,"p":40}],"art":"burger"}]},{"cat":"مشويات وفراخ","icon":"🍗","items":[{"n":"فراخ بانية بلدي","v":[{"n":"بلدي","p":15},{"n":"فينو","p":30}],"art":"chicken"},{"n":"شاورمة فراخ","v":[{"n":"بلدي","p":10},{"n":"فينو","p":20}],"art":"shawarma"},{"n":"لحمة مفرومة","v":[{"n":"بلدي","p":15},{"n":"فينو","p":30}],"art":"kofta"},{"n":"فراخ حلو وحادق","v":[{"n":"بلدي","p":15},{"n":"فينو","p":30}],"art":"chicken"},{"n":"كفتة جريل","v":[{"n":"بلدي","p":15},{"n":"فينو","p":30}],"art":"kofta"},{"n":"كفتة داود باشا","v":[{"n":"بلدي","p":10},{"n":"فينو","p":20}],"art":"kofta"},{"n":"حواوشي","v":[{"n":null,"p":20}],"art":"hawawshi"},{"n":"جمبري","v":[{"n":"بلدي","p":15},{"n":"فينو","p":30}],"art":"shrimp"},{"n":"سمك فيليه","v":[{"n":"بلدي","p":15},{"n":"فينو","p":30}],"art":"fish"},{"n":"استربس","v":[{"n":null,"p":30}],"art":"chicken"}]},{"cat":"جبن وفطور","icon":"🧀","items":[{"n":"جبنة","v":[{"n":"بلدي","p":8},{"n":"فينو","p":10}],"art":"cheese"},{"n":"جبنة بالطماطم","v":[{"n":"بلدي","p":10},{"n":"فينو","p":12}],"art":"cheese"},{"n":"جبنة رومي","v":[{"n":"بلدي","p":10},{"n":"فينو","p":15}],"art":"cheese"},{"n":"جبنة كيري","v":[{"n":"بلدي","p":10},{"n":"فينو","p":15}],"art":"cheese"},{"n":"كيري بطعم الجبنة الرومي","v":[{"n":"بلدي","p":10},{"n":"فينو","p":15}],"art":"cheese"},{"n":"جبنة قديمة","v":[{"n":"بلدي","p":8},{"n":"فينو","p":10}],"art":"cheese"},{"n":"بيض","v":[{"n":"بلدي","p":10},{"n":"فينو","p":12}],"art":"egg"},{"n":"بيض بالبسطرمة","v":[{"n":"بلدي","p":20},{"n":"فينو","p":25}],"art":"egg"},{"n":"بلوبيف","v":[{"n":"بلدي","p":10},{"n":"فينو","p":15}],"art":"deli"},{"n":"بلوبيف بالبيض","v":[{"n":"بلدي","p":15},{"n":"فينو","p":20}],"art":"deli"},{"n":"لانشون بيف","v":[{"n":"بلدي","p":9},{"n":"فينو","p":12}],"art":"deli"},{"n":"لانشون حلواني","v":[{"n":"بلدي","p":12},{"n":"فينو","p":15}],"art":"deli"},{"n":"تونة","v":[{"n":"بلدي","p":12},{"n":"فينو","p":15}],"art":"tuna"}]},{"cat":"حلويات","icon":"🍫","items":[{"n":"حلاوة","v":[{"n":"بلدي","p":8},{"n":"فينو","p":12}],"art":"halawa"},{"n":"حلاوة بالقشطة","v":[{"n":"بلدي","p":12},{"n":"فينو","p":15}],"art":"halawa"},{"n":"مربي","v":[{"n":"بلدي","p":8},{"n":"فينو","p":10}],"art":"jam"},{"n":"مربي بالقشطة","v":[{"n":"بلدي","p":12},{"n":"فينو","p":15}],"art":"jam"},{"n":"نوتيلا","v":[{"n":"بلدي","p":10},{"n":"فينو","p":15}],"art":"nutella"},{"n":"نوتيلا قشطة","v":[{"n":"بلدي","p":15},{"n":"فينو","p":20}],"art":"nutella"},{"n":"سكلانس","v":[{"n":"بلدي","p":15},{"n":"فينو","p":20}],"art":"sweet"}]},{"cat":"بطاطس","icon":"🍟","items":[{"n":"بطاطس","v":[{"n":"بلدي","p":10},{"n":"فينو","p":15}],"art":"fries"},{"n":"بطاطس باكت","v":[{"n":"بلدي","p":10},{"n":"فينو","p":20}],"art":"fries"}]},{"cat":"وجبات","icon":"🍝","items":[{"n":"مكرونة بالفراخ (بانيه أو شاورما)","v":[{"n":null,"p":40}],"art":"pasta"},{"n":"مكرونة باللحمة المفرومة","v":[{"n":null,"p":40}],"art":"pasta"},{"n":"مكرونة بالكبدة","v":[{"n":null,"p":35}],"art":"pasta"},{"n":"مكرونة بالسجق","v":[{"n":null,"p":35}],"art":"pasta"},{"n":"مكرونة بالسجق المدخن","v":[{"n":null,"p":35}],"art":"pasta"},{"n":"مكرونة بسجق بسطرمة","v":[{"n":null,"p":35}],"art":"pasta"},{"n":"اندومي","v":[{"n":null,"p":15}],"art":"noodles"},{"n":"ممبار بوبس","v":[{"n":"صغير","p":20},{"n":"كبير","p":40}],"art":"sausage"}]},{"cat":"مشروبات","icon":"🥤","items":[{"n":"شاي","v":[{"n":null,"p":5}],"art":"tea"},{"n":"قهوة","v":[{"n":null,"p":15}],"art":"coffee"},{"n":"ينسون","v":[{"n":null,"p":5}],"art":"tea"},{"n":"نسكافيه","v":[{"n":null,"p":15}],"art":"coffee"},{"n":"عصير","v":[{"n":"صغير","p":5},{"n":"كبير","p":10}],"art":"juice"}]},{"cat":"إضافات","icon":"🥣","items":[{"n":"بولة صوص إضافية","v":[{"n":null,"p":5}],"art":"sauce"}]}]$json$::jsonb;
begin
  for g in select * from jsonb_array_elements(v_menu) loop
    v_gi := v_gi + 1;
    select c.id into v_cat from public.categories c
     where c.org_id = p_org and c.name = g->>'cat';
    if v_cat is null then
      insert into public.categories(org_id, name, icon, sort_order)
      values (p_org, g->>'cat', g->>'icon', v_gi) returning id into v_cat;
    end if;

    v_pi := 0;
    for it in select * from jsonb_array_elements(g->'items') loop
      v_pi := v_pi + 1;
      continue when exists (select 1 from public.products pr
                            where pr.org_id = p_org and pr.name = it->>'n');

      insert into public.products(org_id, category_id, name, base_price, art_key, sort_order)
      values (p_org, v_cat, it->>'n',
              (select min((x->>'p')::numeric) from jsonb_array_elements(it->'v') x),
              it->>'art', v_pi)
      returning id into v_prod;

      for v in select * from jsonb_array_elements(it->'v') loop
        if v->>'n' is not null then
          insert into public.product_variants(org_id, product_id, name, price)
          values (p_org, v_prod, v->>'n', (v->>'p')::numeric);
        end if;
      end loop;
      v_n := v_n + 1;
    end loop;
  end loop;
  return v_n;
end $$;
